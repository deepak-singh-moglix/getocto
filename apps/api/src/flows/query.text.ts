import { escapeRe } from '../core/directory.service';
import { inr, itemsText, normName, titleCase } from '../common/util';
import { MaterialReceipt, ReceiptStatus } from '../schemas';

/* Pieces of QueryFlow's answers that need no database: name matching, tallies and the reply text. */

export const MODE_LABEL: Record<Line['mode'], string> = { CASH: 'Cash', UPI: 'UPI', IMPREST: 'Imprest', UNTAGGED: 'UPI' };

export interface Line {
  at: Date;
  amount: number;
  mode: 'CASH' | 'UPI' | 'IMPREST' | 'UNTAGGED';
  by: string;
  what: string;
  site?: string;
}

export const NO_SITES = 'Aapki koi site nahi hai, isliye hisaab nahi dikha sakte.';
export const RECEIPT_STATUS: Record<ReceiptStatus, string> = {
  VERIFIED: '✅ confirmed',
  PENDING_DEALER: '⏳ dealer confirm baaki',
  AWAITING_DEALER_PHONE: '⏳ dealer number baaki',
  DISPUTED: '⚠️ disputed',
};
export const shortDay = (d: Date) => d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });

/** A regex for the first real word of a name, at a word start: "rakesh" finds "Rakesh Traders". */
export function nameStartRe(raw?: string | null): RegExp | null {
  const w =
    normName(raw ?? '')
      .split(' ')
      .filter((x) => x.length >= 3)[0] ?? normName(raw ?? '');
  return w ? new RegExp(`(^|[^a-z])${escapeRe(w)}`, 'i') : null;
}

export type MaterialTally = Map<string, { material: string; unit: string; qty: number; deliveries: number }>;

/** Receipts summed per material + unit. With a material filter, only matching lines count. */
export function tallyMaterials<R extends { items: { material?: string | null; qty?: number | null; unit?: string | null }[] }>(
  rows: R[],
  matRe: RegExp | null,
) {
  const tally: MaterialTally = new Map();
  const used: R[] = [];
  for (const r of rows) {
    const items = r.items.filter((i) => !matRe || matRe.test(i.material ?? ''));
    if (!items.length) continue;
    used.push({ ...r, items });
    for (const i of items) {
      const material = titleCase(i.material ?? 'Maal');
      const unit = (i.unit ?? '').toLowerCase();
      const key = `${normName(material)}|${unit}`;
      const t = tally.get(key) ?? { material, unit, qty: 0, deliveries: 0 };
      t.qty += i.qty ?? 0;
      t.deliveries += 1;
      tally.set(key, t);
    }
  }
  return { tally, used };
}

/** Totals per material, the status counts and the five latest deliveries. */
export function materialSummary(tally: MaterialTally, used: MaterialReceipt[], forDealer: boolean) {
  const count = (st: ReceiptStatus[]) => used.filter((r) => st.includes(r.status)).length;
  const qty = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, ''));
  const lines = [...tally.values()]
    .sort((a, b) => b.deliveries - a.deliveries)
    .map(
      (t) =>
        `• ${t.material}: *${t.qty ? `${qty(t.qty)}${t.unit ? ` ${t.unit}` : ''}` : 'qty nahi likhi'}* (${t.deliveries} ${t.deliveries === 1 ? 'delivery' : 'deliveries'})`,
    );
  const recent = used
    .slice(0, 5)
    .map((r) => `${shortDay(r.createdAt)} · ${itemsText(r)}${forDealer ? '' : ` · ${r.dealerName}`} · ${RECEIPT_STATUS[r.status]}`);
  const status = `✅ ${count(['VERIFIED'])} confirmed · ⏳ ${count(['PENDING_DEALER', 'AWAITING_DEALER_PHONE'])} pending · ⚠️ ${count(['DISPUTED'])} disputed`;
  return `${lines.join('\n')}\n${status}\n\n_Recent:_\n${recent.join('\n')}${used.length > 5 ? `\n…aur ${used.length - 5}` : ''}`;
}

/** Totals by mode (cash, UPI, imprest, untagged UPI) and the five latest payments. */
export function paymentSummary(lines: Line[]) {
  const sum = (m: Line['mode']) => lines.filter((l) => l.mode === m).reduce((a, b) => a + b.amount, 0);
  const count = (m: Line['mode']) => lines.filter((l) => l.mode === m).length;
  const parts: string[] = [];
  if (count('CASH')) parts.push(`• Cash: ${inr(sum('CASH'))} (${count('CASH')})`);
  if (count('UPI')) parts.push(`• UPI: ${inr(sum('UPI'))} (${count('UPI')})`);
  if (count('IMPREST')) parts.push(`• Site cash (imprest): ${inr(sum('IMPREST'))} (${count('IMPREST')})`);
  if (count('UNTAGGED')) parts.push(`• UPI, site tag baaki: ${inr(sum('UNTAGGED'))} (${count('UNTAGGED')})`);
  const recent = lines.slice(0, 5).map((l) => `${shortDay(l.at)} · ${inr(l.amount)} · ${MODE_LABEL[l.mode]} · ${l.by}${l.what ? ` · ${l.what}` : ''}`);
  const more = lines.length > 5 ? `\n…aur ${lines.length - 5} entries` : '';
  return `${parts.join('\n')}\n\n_Recent:_\n${recent.join('\n')}${more}`;
}
