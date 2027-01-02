import { Interpretation, MaterialItem, RegisterLine } from '../common/types';
import { materialKey, STOCK_MATERIAL_RE, USE_REPORT_RE, USED_WORDS } from '../flows/stock';

/*
 * Offline reading of stock messages: a register page typed out (or as a photo caption),
 * "aaj 50 bori cement laga" and "cement kitna bacha".
 */

const NUM = '(\\d+(?:\\.\\d+)?)';
const STOCK_UNIT = '(bori|boriyan|bags?|tons?|tonne|mt|kg|quintal|qtl|trolley|trolly|trali|nos|pcs|ltrs?|litres?|liters?|lit|l)';
const QTY_UNIT_RE = new RegExp(`${NUM}\\s*${STOCK_UNIT}\\b`);
const QUESTION_RE = /\?|\b(kitna|kitne|kitni|kya|kab|kaun|batao|btao)\b/;
const CASH_RE = /\b(cash|paisa|paise|budget|rupaye|rs|imprest|kharcha kitna)\b/;

const field = (line: string, words: string) => {
  const m = line.match(new RegExp(`\\b(?:${words})\\s*[:=\\-]?\\s*(${NUM.slice(1, -1)}|nil)\\b`));
  if (!m) return null;
  return m[1] === 'nil' ? 0 : parseFloat(m[1]);
};

/** "5/10", "05-10-26" → "2026-10-05". A day without a year is this year, or last year if it is still ahead. */
export function registerDate(line: string, today: string): string | null {
  const m = line.match(/\b(\d{1,2})[/\-.](\d{1,2})(?:[/\-.](\d{2,4}))?\b/);
  if (!m) return null;
  const [d, mo] = [+m[1], +m[2]];
  if (d < 1 || d > 31 || mo < 1 || mo > 12) return null;
  let y = m[3] ? +m[3] : +today.slice(0, 4);
  if (y < 100) y += 2000;
  const key = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return !m[3] && key > today ? `${y - 1}${key.slice(4)}` : key;
}

/**
 * A typed register page: first line "register cement", then a line per entry:
 *   "OB 189" · "1/10 kharch 99 bacha 90" · "5/10 aaya 200 kharch 155 bacha 45"
 */
export function parseRegister(raw: string, today: string): Interpretation['register'] {
  const lines = raw
    .split(/\n/)
    .map((l) => l.toLowerCase().trim())
    .filter(Boolean);
  const head = lines[0]?.match(/^(?:stock\s+)?register\b\s*[:\-]?\s*(.*)$/);
  if (!head) return null;
  const material = materialKey(head[1] || 'maal');
  let date: string | null = null;
  const rows: RegisterLine[] = [];
  for (const line of lines.slice(1)) {
    date = registerDate(line, today) ?? date;
    const row: RegisterLine = {
      date,
      opening: field(line, 'ob|o\\.b\\.?|opening|b/f|bf'),
      received: field(line, 'aaya|aya|received|recd|in'),
      used: field(line, 'kharch|issue|issued|used|laga|out'),
      balance: field(line, 'bacha|balance|bal'),
    };
    if (row.opening != null || row.received || row.used || row.balance != null) rows.push(row);
  }
  return rows.length ? { material: material.label, unit: material.unit, rows } : null;
}

/** "cement kitna bacha", "stock dikhao": stock left on site (not cash, not deliveries). */
export function stockQuestion(t: string): Partial<Interpretation> | null {
  if (CASH_RE.test(t)) return null;
  const report = stockReportAsk(t);
  if (report) return report;
  const mat = t.match(STOCK_MATERIAL_RE);
  const asksLeft = /\b(bacha|bache|bachi|baki|baaki|left|kitna hai|kitni hai)\b/.test(t) && (!!mat || /\b(maal|saman|samaan|material)\b/.test(t));
  if (!/\bstock\b/.test(t) && !asksLeft) return null;
  return { intent: 'STOCK', query: { name: null, material: mat ? materialKey(mat[0]).label : null } };
}

/**
 * "Diesel issue report", "cement consumption": one material's arrived / used / left, in its own unit.
 * No number (a number is a use to log: "10 ltr diesel issue") and no rupee word.
 */
export function stockReportAsk(text: string): Partial<Interpretation> | null {
  const t = text.toLowerCase();
  const mat = t.match(STOCK_MATERIAL_RE);
  if (!mat || /\d/.test(t) || CASH_RE.test(t) || /₹|\b(kharcha|paise|paisa|rupay\w*|amount|cost)\b/.test(t) || !USE_REPORT_RE.test(t)) return null;
  return { intent: 'STOCK', query: { name: null, material: materialKey(mat[0]).label } };
}

/** "aaj 50 bori cement laga, 2 trolley ret bhi": material used today (never a question or money). */
export function stockUsed(t: string): Partial<Interpretation> | null {
  if (QUESTION_RE.test(t) || /\brs\b/.test(t) || !USED_WORDS.test(t) || !STOCK_MATERIAL_RE.test(t)) return null;
  const items: MaterialItem[] = [];
  for (const clause of t.split(/,|\baur\b|\band\b|\bbhi\b/)) {
    const mat = clause.match(STOCK_MATERIAL_RE);
    const q = clause.match(QTY_UNIT_RE) ?? clause.match(new RegExp(`${NUM}\\s+(?=${STOCK_MATERIAL_RE.source})`));
    // Diesel is stock only in litres: "500 diesel kharch hua" is rupees.
    if (!mat || !q || (materialKey(mat[0]).key === 'diesel' && !q[2])) continue;
    items.push({ material: materialKey(mat[0]).label, qty: parseFloat(q[1]), unit: q[2] ?? null });
  }
  return items.length ? { intent: 'STOCK_USED', material: { items } } : null;
}
