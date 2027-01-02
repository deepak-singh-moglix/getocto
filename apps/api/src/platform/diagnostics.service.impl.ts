import { Injectable, NotFoundException } from '@nestjs/common';
import type { BugReport, ErrorChat, ErrorGroup, ErrorReport } from '@octo/shared';
import { dayFile, istDays, isNoise, LogLine, maskPhones, problemKey, readLines } from '../common/log-files';
import { logDir } from '../common/logger';
import { istDateKey } from '../common/util';
import { CompanyRepository, isRecordId, MessageLogRepository, MessageTraceRepository } from '../repositories';
import { MessageLog, MessageTrace } from '../schemas';
import { DiagnosticsService } from './diagnostics.service';

/** Lines read per Errors page: a runaway loop must not make the page slow. */
const MAX_LINES = 20_000;
/** Chat messages named per problem. */
const CHATS_PER_GROUP = 5;

@Injectable()
export class DiagnosticsServiceImpl implements DiagnosticsService {
  constructor(
    private readonly traces: MessageTraceRepository,
    private readonly logs: MessageLogRepository,
    private readonly companies: CompanyRepository,
  ) {}

  async errors(days: number): Promise<ErrorReport> {
    const n = Math.min(Math.max(Math.round(days) || 3, 1), 14);
    const dir = logDir();
    if (!dir) return { days: n, logsOn: false, groups: [], lines: 0 };
    const lines: LogLine[] = [];
    for (const day of istDays(n)) {
      const f = dayFile(dir, 'error', day);
      if (f && lines.length < MAX_LINES)
        lines.push(...(await readLines(f, (l) => (l.level === 'error' || l.level === 'warn') && !isNoise(l), MAX_LINES - lines.length)));
    }
    const groups = groupLines(lines);
    const rids = [...new Set(groups.flatMap((g) => g.rids.filter((r) => r.startsWith('octo-wa-')).slice(0, CHATS_PER_GROUP)))];
    const traces = rids.length ? await this.traces.byRequestIds(rids) : [];
    const names = await this.companyNames(traces);
    const byRid = new Map(traces.map((t) => [t.requestId!, t]));
    return {
      days: n,
      logsOn: true,
      lines: lines.length,
      groups: groups.map(({ rids: ids, ...g }) => {
        const chats = ids
          .map((r) => byRid.get(r))
          .filter((t): t is MessageTrace => !!t)
          .slice(0, CHATS_PER_GROUP);
        return { ...g, chats: chats.map((t) => chatOf(t, names)), otherRequests: ids.filter((r) => !byRid.has(r)).length };
      }),
    };
  }

  async bugReport(messageLogId: string): Promise<BugReport> {
    const msg = isRecordId(messageLogId) ? await this.logs.byIdAnyCompany(messageLogId) : null;
    if (!msg) throw new NotFoundException('Message not found');
    const trace = await this.traces.ofMessage(messageLogId);
    const around = await this.logs.around(msg.phone, msg.createdAt, 6, 12);
    const at = around.findIndex((m) => String(m.id) === String(msg.id));
    const before = around.slice(0, Math.max(at, 0));
    // The replies: what OCTO sent after it, up to the user's next message.
    const after: MessageLog[] = [];
    for (const m of around.slice(at + 1)) {
      if (m.direction === 'in') break;
      after.push(m);
    }
    const rid = trace?.requestId ?? (await this.findRequest(msg));
    const lines = rid ? await this.linesOf(rid, msg.createdAt) : [];
    const names = trace ? await this.companyNames([trace]) : new Map<string, string>();
    return {
      text: maskPhones(reportText({ msg, trace, before, after, rid, lines, company: trace?.who.companyId ? names.get(String(trace.who.companyId)) : null })),
    };
  }

  private async companyNames(traces: MessageTrace[]) {
    const ids = [
      ...new Set(
        traces
          .map((t) => t.who.companyId)
          .filter(Boolean)
          .map(String),
      ),
    ];
    const rows = ids.length ? await this.companies.names(ids) : [];
    return new Map(rows.map((c) => [String(c.id), c.name]));
  }

  /** A message from before traces kept the request id: its "turn: START" line, by phone and time. */
  private async findRequest(msg: MessageLog): Promise<string | null> {
    const dir = logDir();
    const f = dir && dayFile(dir, 'app', istDateKey(msg.createdAt));
    if (!f) return null;
    const start = `turn: START - from: ${msg.phone} `;
    const hits = await readLines(f, (l) => l.context === 'Turn' && l.message.startsWith(start), 2000);
    const t = msg.createdAt.getTime();
    const near = hits.map((l) => ({ rid: l.rid, gap: Math.abs(stampMs(l.at) - t) })).sort((a, b) => a.gap - b.gap)[0];
    return near && near.gap < 15_000 ? near.rid : null;
  }

  private async linesOf(rid: string, at: Date): Promise<LogLine[]> {
    const dir = logDir();
    const f = dir && dayFile(dir, 'app', istDateKey(at));
    return f ? readLines(f, (l) => l.rid === rid, 300) : [];
  }
}

type Grouped = Omit<ErrorGroup, 'chats' | 'otherRequests'> & { rids: string[] };

/** Lines of the same problem together; the latest line stands for the group. Latest problem first, errors before warnings. */
export function groupLines(lines: LogLine[]): Grouped[] {
  const map = new Map<string, Grouped>();
  for (const l of lines) {
    const key = problemKey(l);
    let g = map.get(key);
    if (!g) {
      g = { key, level: l.level === 'error' ? 'error' : 'warn', context: l.context, message: '', count: 0, firstAt: l.at, lastAt: l.at, more: [], rids: [] };
      map.set(key, g);
    }
    g.count++;
    if (l.at < g.firstAt) g.firstAt = l.at;
    if (l.at >= g.lastAt) {
      g.lastAt = l.at;
      g.message = maskPhones(l.message);
      g.more = l.more.map(maskPhones);
    }
    if (l.rid && !g.rids.includes(l.rid)) g.rids.unshift(l.rid);
  }
  for (const g of map.values()) if (!g.message) g.message = maskPhones(lines.find((l) => problemKey(l) === g.key)!.message);
  return [...map.values()].sort((a, b) => (a.level === b.level ? b.lastAt.localeCompare(a.lastAt) : a.level === 'error' ? -1 : 1));
}

function chatOf(t: MessageTrace, names: Map<string, string>): ErrorChat {
  return {
    messageLogId: t.messageLogId ? String(t.messageLogId) : null,
    conv: t.conv,
    at: new Date(t.receivedAt).toISOString(),
    text: t.text ? maskPhones(t.text) : null,
    who: t.who.name ? `${t.who.name}${t.who.role ? ` (${t.who.role})` : ''}` : null,
    company: t.who.companyId ? (names.get(String(t.who.companyId)) ?? null) : null,
  };
}

/** "2026-12-23 17:00:18.722" (IST) as epoch ms. */
function stampMs(at: string): number {
  return new Date(`${at.replace(' ', 'T')}+05:30`).getTime();
}

const IST = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().replace('T', ' ').slice(0, 19);

/** What one message looks like in the report: its text, and the buttons or list it offered. */
export function messageLine(m: Pick<MessageLog, 'direction' | 'type' | 'text' | 'payload' | 'createdAt'>): string {
  const who = m.direction === 'in' ? 'USER' : 'OCTO';
  const text = (m.text ?? `[${m.type}]`).replace(/\n+/g, '\n      ');
  const p = m.payload ?? {};
  const options = [
    ...(p.buttons ?? []).map((b: { title: string }) => b.title),
    ...(p.sections ?? []).flatMap((s: { rows?: { title: string }[] }) => (s.rows ?? []).map((r) => r.title)),
  ];
  const opts = m.direction === 'out' && options.length ? `\n      [${options.join(' | ')}]` : '';
  const kind = m.type !== 'text' && m.type !== 'buttons' ? ` (${m.type})` : '';
  return `${IST(new Date(m.createdAt)).slice(11)} ${who}${kind}: ${text}${opts}`;
}

interface ReportParts {
  msg: MessageLog;
  trace: MessageTrace | null;
  before: MessageLog[];
  after: MessageLog[];
  rid: string | null;
  lines: LogLine[];
  company?: string | null;
}

export function reportText(p: ReportParts): string {
  const { msg, trace } = p;
  const who = trace?.who;
  const out = [
    `OCTO bug report · ${IST(new Date(msg.createdAt))} IST`,
    `Chat: ${msg.phone} · ${msg.channel}${who?.name ? ` · ${who.name}${who.role ? ` (${who.role})` : ''}` : ''}${p.company ? ` · ${p.company}` : ''}`,
    `Message id: ${msg.id}${p.rid ? ` · request ${p.rid}` : ''}`,
    '',
    '— The message',
    messageLine(msg),
    '',
    '— OCTO replied',
    ...(p.after.length ? p.after.map(messageLine) : ['(nothing)']),
  ];
  if (trace) {
    out.push('', `— Trace: ${trace.status} · ${trace.totalMs} ms · ${trace.replies} sent${trace.error ? ` · error: ${trace.error}` : ''}`);
    for (const s of trace.steps) out.push(`${s.ok ? ' ' : '!'} +${s.at}ms ${s.name}${s.ms != null ? ` (${s.ms}ms)` : ''}${s.detail ? ` · ${s.detail}` : ''}`);
  } else out.push('', '— Trace: none (older than 30 days, or from before traces)');
  out.push('', '— Chat before it', ...(p.before.length ? p.before.map(messageLine) : ['(nothing)']));
  out.push('', `— Server log lines${p.lines.length ? '' : ': none found (log files are kept 30 days)'}`);
  for (const l of p.lines) out.push(`${l.at.slice(11)} [${l.level}] ${l.context ? `[${l.context}] ` : ''}${l.message}`, ...l.more.map((m) => `    ${m}`));
  return out.join('\n');
}
