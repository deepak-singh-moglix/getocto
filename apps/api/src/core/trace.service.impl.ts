import { Injectable, Logger } from '@nestjs/common';
import { AsyncLocalStorage } from 'async_hooks';
import { Types } from 'mongoose';
import { MessageTrace, TraceStep } from '../schemas';
import { MessageTraceRepository } from '../repositories';
import { clip } from '../common/util';
import { maskPhones } from '../common/instrument';
import { newRequestId, withRequest } from '../common/request-context';
import { StepOptions, TracePatch, TraceService, TraceStart } from './trace.service';

/** Message text in a log line: one line, phone numbers masked, at most 80 characters. */
const logText = (t: string) => JSON.stringify(clip(maskPhones(t.replace(/\s+/g, ' ')), 80));

/** A loop that keeps sending must not grow a trace without end. */
const MAX_STEPS = 200;

type Draft = Omit<MessageTrace, '_id' | 'createdAt'>;

/** A trace being recorded. `t0` is the arrival time in ms. */
interface Live {
  doc: Draft;
  t0: number;
  ended: boolean;
}

/** Starts a draft: arrival is step 0, and the user's own send time comes first when known. */
export function draftOf(s: TraceStart, now = Date.now()): Live {
  const received = s.receivedAt ?? new Date(now);
  const t0 = received.getTime();
  const steps: TraceStep[] = [];
  if (s.sentAt) steps.push({ at: s.sentAt.getTime() - t0, name: 'Sent by user', detail: s.channel, ok: true });
  steps.push({ at: 0, name: s.channel === 'whatsapp' ? 'Webhook from Meta' : 'Message from web chat', detail: clip(s.text), ok: true });
  if (now - t0 > 5) steps.push({ at: now - t0, name: 'Parsed', detail: s.kind === 'text' ? null : `${s.kind} downloaded`, ms: now - t0, ok: true });
  return {
    t0,
    ended: false,
    doc: {
      conv: s.conv ?? s.phone,
      phone: s.phone,
      channel: s.channel,
      kind: s.kind,
      text: clip(s.text, 300),
      who: {},
      sentAt: s.sentAt ?? null,
      receivedAt: received,
      totalMs: 0,
      status: 'ok',
      error: null,
      replies: 0,
      steps,
      messageLogId: null,
    },
  };
}

@Injectable()
export class TraceServiceImpl implements TraceService {
  private readonly log = new Logger('Turn');
  private readonly als = new AsyncLocalStorage<Live>();

  constructor(private readonly traces: MessageTraceRepository) {}

  /** One chat message: its own request id, so its log lines can be read start to finish. */
  begin<T>(start: TraceStart, fn: () => Promise<T>): Promise<T> {
    return withRequest(newRequestId('wa'), () => {
      this.log.log(
        `turn: START - from: ${maskPhones(start.phone)} - channel: ${start.channel} - type: ${start.kind}${start.text ? ` - text: ${logText(start.text)}` : ''}`,
      );
      return this.als.run(draftOf(start), fn);
    });
  }

  private live(): Live | null {
    const l = this.als.getStore();
    return l && !l.ended ? l : null;
  }

  step(name: string, detail?: string | null, opts: StepOptions = {}) {
    const l = this.live();
    if (!l) return;
    if (opts.reply) l.doc.replies++;
    if (l.doc.steps.length >= MAX_STEPS) return;
    // A message to someone else in the same turn (the dealer's confirm, the owner's alert) says who.
    const other = opts.to && opts.to !== l.doc.conv && opts.to !== l.doc.phone ? `to ${opts.to}` : null;
    const d = [other, detail].filter(Boolean).join(' · ') || null;
    l.doc.steps.push({ at: Date.now() - l.t0, name, detail: d, ms: opts.ms ?? null, ok: opts.ok ?? true });
    const line = `turn: ${name}${d ? ` - ${logText(d)}` : ''}${opts.ms != null ? ` - et: ${opts.ms}ms` : ''}`;
    if (opts.ok === false) this.log.warn(line);
    else this.log.log(line);
  }

  async timed<T>(name: string, fn: () => Promise<T>, detail?: (r: T) => string | null): Promise<T> {
    const started = Date.now();
    try {
      const r = await fn();
      this.step(name, detail ? detail(r) : null, { ms: Date.now() - started });
      return r;
    } catch (e) {
      this.step(name, (e as Error)?.message ?? String(e), { ms: Date.now() - started, ok: false });
      throw e;
    }
  }

  set(patch: TracePatch) {
    const l = this.live();
    if (!l) return;
    if (patch.conv) l.doc.conv = patch.conv;
    if (patch.messageLogId !== undefined) l.doc.messageLogId = patch.messageLogId;
    if (patch.who) l.doc.who = { ...l.doc.who, ...patch.who };
  }

  fail(error: unknown) {
    const l = this.live();
    if (!l) return;
    const msg = (error as Error)?.message ?? String(error);
    l.doc.status = 'error';
    l.doc.error = msg.slice(0, 500);
    this.step('Failed', msg, { ok: false });
  }

  async end(status: 'ok' | 'skipped' = 'ok') {
    const l = this.live();
    if (!l) return;
    this.step(status === 'skipped' ? 'Skipped' : 'Done', l.doc.replies ? `${l.doc.replies} message(s) sent` : 'no reply');
    l.ended = true;
    if (l.doc.status !== 'error') l.doc.status = status;
    l.doc.totalMs = Date.now() - l.t0;
    this.log.log(`turn: COMPLETED - status: ${l.doc.status} - replies: ${l.doc.replies} - total_time: ${l.doc.totalMs}ms`);
    try {
      await this.traces.create(l.doc);
    } catch (e) {
      this.log.error(`message_traces save failed: ${e.message}`);
    }
  }

  async ofMessage(messageLogId: string) {
    if (!Types.ObjectId.isValid(messageLogId)) return null;
    return this.traces.ofMessage(new Types.ObjectId(messageLogId));
  }

  latest(q: { conv?: string; limit?: number }) {
    const limit = Math.min(Math.max(Number(q.limit) || 50, 1), 200);
    return this.traces.latest(q.conv || null, limit);
  }
}
