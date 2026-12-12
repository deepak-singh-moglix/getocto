import { existsSync, readFileSync } from 'fs';
import { dirname, join } from 'path';

/** Walks up from this file until it finds the monorepo root (package.json with workspaces). */
export function findRepoRoot(start = __dirname): string {
  let dir = start;
  for (let i = 0; i < 8; i++) {
    const pkg = join(dir, 'package.json');
    if (existsSync(pkg)) {
      try {
        if (JSON.parse(readFileSync(pkg, 'utf8')).workspaces) return dir;
      } catch {
        /* ignore */
      }
    }
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return process.cwd();
}

export const IST_TZ = 'Asia/Kolkata';
const IST_OFFSET_MIN = 330;

/** YYYY-MM-DD for the given instant, in IST. */
export function istDateKey(d: Date = new Date()): string {
  const t = new Date(d.getTime() + IST_OFFSET_MIN * 60_000);
  return t.toISOString().slice(0, 10);
}

/** [start, end) of the IST calendar day containing `d`, as UTC instants. */
export function istDayRange(dateKey: string = istDateKey()): { start: Date; end: Date } {
  const start = new Date(`${dateKey}T00:00:00.000+05:30`);
  return { start, end: new Date(start.getTime() + 86_400_000) };
}

export function istTime(d: Date): string {
  return d.toLocaleTimeString('en-IN', { timeZone: IST_TZ, hour: '2-digit', minute: '2-digit', hour12: true });
}

export function istDateLabel(dateKey: string): string {
  return new Date(`${dateKey}T12:00:00+05:30`).toLocaleDateString('en-IN', {
    timeZone: IST_TZ,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** ₹ formatting with Indian digit grouping. */
export function inr(n: number): string {
  const v = Math.round((n + Number.EPSILON) * 100) / 100;
  return 'Rs. ' + v.toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** Normalises an Indian phone number to digits with country code (91XXXXXXXXXX). */
export function normalizePhone(raw: string): string {
  const digits = (raw || '').replace(/\D/g, '');
  if (digits.length === 10) return '91' + digits;
  if (digits.length === 11 && digits.startsWith('0')) return '91' + digits.slice(1);
  return digits;
}

export function normName(s: string): string {
  return (s || '')
    .toLowerCase()
    .replace(/\b(m\/s|ms|shri|sh|ji|bhai|traders?|building|material|materials|enterprises?|co|company|and|&)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Very small fuzzy matcher: exact normalised, then containment, then token overlap. */
export function fuzzyPick<T>(query: string | undefined | null, items: T[], label: (t: T) => string[]): T | undefined {
  if (!query) return undefined;
  const q = normName(query);
  if (!q) return undefined;
  const qTokens = new Set(q.split(' '));
  let best: { item: T; score: number } | undefined;
  for (const item of items) {
    for (const raw of label(item)) {
      const l = normName(raw);
      if (!l) continue;
      let score = 0;
      if (l === q) score = 100;
      else if (l.includes(q) || q.includes(l)) score = 70;
      else {
        const lt = l.split(' ');
        const overlap = lt.filter((t) => qTokens.has(t)).length;
        if (overlap) score = (40 * overlap) / Math.max(lt.length, qTokens.size);
      }
      if (score > (best?.score ?? 0)) best = { item, score };
    }
  }
  return best && best.score >= 20 ? best.item : undefined;
}

export function maskUtr(utr?: string | null): string {
  if (!utr) return '-';
  return utr.length > 6 ? utr.slice(0, 4) + 'xxxx' + utr.slice(-2) : utr;
}

export function titleCase(s: string): string {
  return (s || '').replace(/\w\S*/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase());
}

/**
 * Pulls a bare name out of a conversational reply during onboarding, e.g.
 * "moglix hai mere company ka naam" → "Moglix", "mera naam Deepak hai" → "Deepak",
 * "my company name is Acme Builders" → "Acme Builders". Plain names pass through.
 */
export function extractName(text: string): string {
  const raw = (text || '').replace(/\s+/g, ' ').trim();
  const mine = '(?:mer[aie]|hamar[aie]|humar[aie]|apn[aie]|my|our)';
  const subject = '(?:company|compny|kampani|kampany|firm|business|dukaan|naam|nam|name)';
  const patterns = [
    // "<name> hai mere company ka naam" / "<name> is my name"
    new RegExp(`^(.+?)\\s+(?:hai|he|h|is)\\s+${mine}\\b.*$`, 'i'),
    // "mere company ka naam <name> hai" / "my company name is <name>" / "naam: <name>"
    new RegExp(`^(?:.*?\\b)?(?:naam|nam|name)\\s*(?:hai|he|h|is|:|-|=)?\\s+(.+)$`, 'i'),
    // "<name> naam hai" / "<name> company hai"
    new RegExp(`^(.+?)\\s+${subject}\\s*(?:hai|he|h|is)?$`, 'i'),
    // "main Deepak hoon" / "I am Deepak" / "this is Deepak"
    /^(?:main|mai|mein|i am|i'm|im|this is|yeh|ye)\s+(.+?)$/i,
  ];
  let name = raw;
  for (const re of patterns) {
    const m = raw.match(re);
    if (m?.[1]?.trim()) {
      name = m[1];
      break;
    }
  }
  name = name
    .replace(/^(?:ji|sir|haan|han|ha|ok|okay)[\s,]+/i, '')
    .replace(/[\s,]+(?:hai|he|h|hoon|hun|hu|ji|here)$/i, '')
    .replace(/^["'“”‘’\s]+|["'“”‘’.!?\s]+$/g, '')
    .trim();
  if (name.length < 2) name = raw;
  // Keep deliberate casing ("ABC Infra"); fix all-lowercase input.
  return name === name.toLowerCase() ? titleCase(name) : name;
}

let lastOrigin: string | null = null;

/** Notes the public origin of an incoming request (behind a tunnel: x-forwarded-*). */
export function rememberOrigin(req: { headers: Record<string, any> }) {
  const host = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '');
  if (!host || /^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(host)) return;
  const proto = String(req.headers['x-forwarded-proto'] ?? 'https').split(',')[0];
  lastOrigin = `${proto}://${host}`;
}

/** Base URL for links sent on WhatsApp: PUBLIC_URL, else the last public origin seen. */
export function publicUrl(): string {
  return (process.env.PUBLIC_URL?.trim() || lastOrigin || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, '');
}

/** "200 bags Ultratech Cement, 2 ton Sariya" */
export function itemsText(r: { items: { material: string; qty?: number | null; unit?: string | null }[] }): string {
  return r.items.map((i) => [i.qty, i.unit, i.material].filter((x) => x != null && x !== '').join(' ')).join(', ');
}
