import { createReadStream, existsSync } from 'fs';
import { join } from 'path';
import { createInterface } from 'readline';
import { createGunzip } from 'zlib';

/**
 * Reading the log files logger.ts writes (LOG_DIR): one file per day, finished days gzipped.
 *   2026-12-23 17:00:18.722 [warn] [octo-wa-…]: [Router] message
 *   …continuation lines (an error's stack) have no stamp and belong to the line above.
 */

export interface LogLine {
  /** IST wall clock as written: "2026-12-23 17:00:18.722". */
  at: string;
  level: string;
  /** The request id, or null for "-". */
  rid: string | null;
  context: string | null;
  message: string;
  /** Stack or other lines that followed it. */
  more: string[];
}

const LINE_RE = /^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3}) \[(\w+)\] \[([^\]]*)\]: (?:\[([^\]]+)\] )?(.*)$/;

export function parseLine(s: string): Omit<LogLine, 'more'> | null {
  const m = s.match(LINE_RE);
  if (!m) return null;
  return { at: m[1], level: m[2], rid: m[3] === '-' ? null : m[3], context: m[4] ?? null, message: m[5] };
}

/** The file of one IST day ("2026-12-23"), plain or gzipped, or null when there is none. */
export function dayFile(dir: string, name: 'app' | 'error', day: string): string | null {
  for (const f of [`${name}-${day}.log`, `${name}-${day}.log.gz`]) if (existsSync(join(dir, f))) return join(dir, f);
  return null;
}

/** Every line of a file, continuation lines attached; `keep` picks which to return. */
export async function readLines(file: string, keep: (l: Omit<LogLine, 'more'>) => boolean, max = 5000): Promise<LogLine[]> {
  const raw = createReadStream(file);
  const input = file.endsWith('.gz') ? raw.pipe(createGunzip()) : raw;
  const out: LogLine[] = [];
  let cur: LogLine | null = null;
  try {
    for await (const s of createInterface({ input, crlfDelay: Infinity })) {
      const p = parseLine(s);
      if (!p) {
        if (cur && cur.more.length < 12) cur.more.push(s);
        continue;
      }
      cur = null;
      if (out.length >= max || !keep(p)) continue;
      cur = { ...p, more: [] };
      out.push(cur);
    }
  } catch {
    // A file cut off mid-write or a broken .gz: what was read so far is still useful.
  }
  return out;
}

/** The IST days from `days - 1` days ago to today, oldest first. */
export function istDays(days: number, now = Date.now()): string[] {
  const out: string[] = [];
  for (let i = days - 1; i >= 0; i--) out.push(new Date(now + 330 * 60_000 - i * 86_400_000).toISOString().slice(0, 10));
  return out;
}

/**
 * One key for lines that are the same problem: numbers, ids, quoted text and JSON arguments
 * vary between occurrences, so they are blanked.
 */
export function problemKey(l: Pick<LogLine, 'level' | 'context' | 'message'>): string {
  const m = l.message
    .replace(/ - args: \(.*?\)(?= - |$)/, '')
    .replace(/ - (total_time|et|result): [^-]*/g, '')
    .replace(/"[^"]*"/g, '"…"')
    .replace(/\b[0-9a-f]{24}\b/g, '#')
    .replace(/\bocto-\w+-[\w-]{21}\b/g, '#')
    .replace(/\bwamid\.[\w=+/-]+/g, 'wamid#')
    .replace(/\d+(\.\d+)?/g, '#')
    .slice(0, 160);
  return `${l.level}|${l.context ?? ''}|${m}`;
}

/** Request noise, not a fault: a 4xx answer to an HTTP call (the reason is logged on its own line). */
export function isNoise(l: Pick<LogLine, 'context' | 'message'>): boolean {
  return l.context === 'Http' && / - status: 4\d\d\b/.test(l.message);
}

/** What the admin pages show of a log line: phones cut to their last 4 digits, sign-in and share tokens hidden (lines written before they were hidden in the log). */
export function cleanLine(s: string): string {
  return maskPhones(s.replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, '[redacted]').replace(/\/api\/s\/[A-Za-z0-9_-]{16,64}/g, '/api/s/[redacted]'));
}

/** Phone numbers down to their last 4 digits: a bug report may be pasted anywhere. */
export function maskPhones(s: string): string {
  return s.replace(/(?<!\d)(?:\+?91)?\d{6}(\d{4})(?!\d)/g, '…$1');
}
