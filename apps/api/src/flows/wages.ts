import { inr, istDateKey } from '../common/util';
import type { WageLine } from '../schemas';

/*
 * Weekly wage (hafta) math, kept free of the database so it can be unit-tested.
 * The wage week is the 7 days ending on the company's pay day (default Saturday).
 */

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY = 86_400_000;

/** Weekday of an IST date key, 0 = Sunday. */
export function weekdayOf(dateKey: string) {
  return new Date(`${dateKey}T12:00:00Z`).getUTCDay();
}

export function addDays(dateKey: string, n: number) {
  return new Date(new Date(`${dateKey}T12:00:00Z`).getTime() + n * DAY).toISOString().slice(0, 10);
}

/** The wage week that `dateKey` falls in: it ends on the next pay day (today, if today is pay day). */
export function wageWeek(wageDay: number, dateKey = istDateKey()) {
  const to = addDays(dateKey, (wageDay - weekdayOf(dateKey) + 7) % 7);
  return { from: addDays(to, -6), to };
}

/** The week before `week`. */
export function previousWeek(week: { from: string; to: string }) {
  return { from: addDays(week.from, -7), to: addDays(week.to, -7) };
}

/** "7 – 13 Dec". */
export function weekLabel(week: { from: string; to: string }) {
  const f = (k: string, month: boolean) =>
    new Date(`${k}T12:00:00+05:30`).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', ...(month ? { month: 'short' } : {}) });
  const sameMonth = week.from.slice(0, 7) === week.to.slice(0, 7);
  return `${f(week.from, !sameMonth)} – ${f(week.to, true)}`;
}

/** Days × rate − advances − already paid + what was left over last time. Rounded to rupees. */
export function wageLine(
  w: { workerId: WageLine['workerId']; name: string; kind: string; rate: number },
  f: { days: number; advance: number; paid: number; carry: number },
): WageLine {
  const [gross, advance, paid, carry] = [f.days * w.rate, f.advance, f.paid, f.carry].map(Math.round);
  // The net is worked from the rounded parts, so the line adds up as shown.
  return { ...w, days: f.days, gross, advance, paid, carry, net: gross - advance - paid + carry };
}

/** What gets paid: only lines with something owed. Negative lines carry into the next week. */
export function payable(lines: WageLine[]) {
  return lines.filter((l) => l.net > 0);
}

export function total(lines: WageLine[]) {
  return payable(lines).reduce((a, l) => a + l.net, 0);
}

/** A line worth showing: worked, got an advance, or has something carried. */
export function active(l: WageLine) {
  return l.days > 0 || l.advance > 0 || l.paid > 0 || l.carry !== 0;
}

/** "Raju (Mistri): 6 din × Rs. 900 = Rs. 5,400 − advance Rs. 500 = *Rs. 4,900*". */
export function lineText(l: WageLine) {
  const parts = [`${l.days} din × ${inr(l.rate)} = ${inr(l.gross)}`];
  if (l.advance) parts.push(`advance ${inr(l.advance)}`);
  if (l.paid) parts.push(`pehle diya ${inr(l.paid)}`);
  if (l.carry < 0) parts.push(`pichla advance ${inr(-l.carry)}`);
  const head = parts.join(' − ');
  const tail = l.net > 0 ? `*${inr(l.net)}*` : l.net === 0 ? 'kuch baaki nahi' : `${inr(-l.net)} advance agle hafte katega`;
  return `${l.name} (${l.kind}): ${head}${l.carry > 0 ? ` + pichla ${inr(l.carry)}` : ''} = ${tail}`;
}

export type SheetStatus = 'OPEN' | 'APPROVED' | 'PAID';
export const STATUS_TEXT: Record<SheetStatus, string> = { OPEN: '⏳ Approve baaki', APPROVED: '✅ Malik ne approve kiya', PAID: '💸 Paid' };

/** The WhatsApp hafta sheet for one site and week. */
export function sheetText(siteName: string, week: { from: string; to: string }, lines: WageLine[], status: SheetStatus, opts: { running?: boolean } = {}) {
  const shown = lines.filter(active);
  const head = `👷 *Hafta sheet* · ${siteName} · ${weekLabel(week)}${opts.running ? ' (abhi tak)' : ''}`;
  if (!shown.length) return `${head}\nIs hafte kisi worker ki haazri nahi lagi.`;
  const pay = payable(shown);
  return [
    head,
    '',
    ...shown.map(lineText),
    '',
    `*Kul dena: ${inr(total(shown))}* (${pay.length} ${pay.length === 1 ? 'worker' : 'workers'})`,
    STATUS_TEXT[status],
  ].join('\n');
}
