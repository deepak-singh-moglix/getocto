import { Interpretation } from '../common/types';
import { istDateKey } from '../common/util';

/* Which day a "report" / "pdf" request is about: "kal ka", "do din pehle", "31 dec ka". */

const DAY_MS = 86_400_000;
/** Reports go this far back; older asks get today's, as before. */
const MAX_DAYS_BACK = 92;
const NUM: Record<string, number> = {
  ek: 1,
  one: 1,
  do: 2,
  two: 2,
  teen: 3,
  tin: 3,
  three: 3,
  char: 4,
  chaar: 4,
  four: 4,
  paanch: 5,
  panch: 5,
  five: 5,
  chhe: 6,
  che: 6,
  six: 6,
  saat: 7,
  sat: 7,
  seven: 7,
};
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** The day asked for (YYYY-MM-DD), today when none is named or it is in the future or too old. */
export function reportDay(interp: Interpretation | null | undefined, text?: string | null, now = new Date()): string {
  const today = istDateKey(now);
  const asked = validDay(interp?.reportDate, now) ?? validDay(dayFromText(text ?? '', now), now);
  if (asked) return asked;
  if (interp?.query?.period === 'YESTERDAY') return istDateKey(new Date(now.getTime() - DAY_MS));
  return today;
}

function validDay(d: string | null | undefined, now: Date): string | null {
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const back = (Date.parse(`${istDateKey(now)}T00:00:00Z`) - Date.parse(`${d}T00:00:00Z`)) / DAY_MS;
  return back >= 0 && back <= MAX_DAYS_BACK ? d : null;
}

/** Typo-tolerant reading of the day in the message itself (used when the AI gives none). */
export function dayFromText(raw: string, now = new Date()): string | null {
  const t = raw.toLowerCase();
  const ago = (n: number) => istDateKey(new Date(now.getTime() - n * DAY_MS));
  const n = t.match(
    /\b(\d{1,2}|ek|one|do|two|teen|tin|three|chaa?r|four|paa?nch|five|chh?e|six|saat|sat|seven)\s*(din|dino|dinon|days?)\s*(pehle|pahle|phle|pehele|purana|ago|back|before)\b/,
  );
  if (n) return ago(/^\d+$/.test(n[1]) ? Number(n[1]) : NUM[n[1]]);
  if (/\b(parso|parson|parsoo|day before yesterday)\b/.test(t)) return ago(2);
  if (/\b(kal|kl|yesterday|pichle din)\b/.test(t)) return ago(1);
  return dateIn(t, now);
}

/** "31 dec", "dec 31", "31/12", "31 tarikh" → the latest such date not after today. */
function dateIn(t: string, now: Date): string | null {
  const [y, m] = istDateKey(now).split('-').map(Number);
  let day: number | null = null;
  let month: number | null = null;
  const named = [...t.matchAll(/\b(\d{1,2})\s*(?:st|nd|rd|th)?\s*([a-z]{3})[a-z]*\b/g)].find((x) => MONTHS.includes(x[2]));
  const named2 = !named && [...t.matchAll(/\b([a-z]{3})[a-z]*\s+(\d{1,2})\b/g)].find((x) => MONTHS.includes(x[1]));
  if (named) [day, month] = [Number(named[1]), MONTHS.indexOf(named[2]) + 1];
  else if (named2) [day, month] = [Number(named2[2]), MONTHS.indexOf(named2[1]) + 1];
  const slash = !day && t.match(/\b(\d{1,2})[/.-](\d{1,2})\b/);
  if (slash) [day, month] = [Number(slash[1]), Number(slash[2])];
  const tarikh = !day && t.match(/\b(\d{1,2})\s*(?:tarikh|tareekh|tarik|date)\b/);
  // "30 tarikh" on 2 Jan is 30 Dec: the latest 30th not after today.
  if (tarikh) [day, month] = [Number(tarikh[1]), Number(tarikh[1]) > Number(istDateKey(now).slice(8)) ? ((m + 10) % 12) + 1 : m];
  if (!day || !month || day > 31 || month > 12) return null;
  const key = (yy: number) => `${yy}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return key(y) <= istDateKey(now) ? key(y) : key(y - 1);
}
