import { DEFAULT_LANG, Lang } from '../common/i18n';
import { titleCase } from '../common/util';
import { RegisterRow } from '../schemas';
import { STOCK } from './text/stock.text';

/*
 * Pure helpers for site stock: naming a material the same way everywhere, units, and the
 * register page check (is each written balance = previous balance + received − used?).
 */

/** Canonical materials: the words people use for each, and the unit stock is kept in. */
const MATERIALS: { key: string; label: string; unit: string; re: RegExp }[] = [
  { key: 'cement', label: 'Cement', unit: 'bori', re: /\b(cement|siment|opc|ppc|ultratech|ultra tech|acc|ambuja|jk|shree|birla)\b/ },
  { key: 'sariya', label: 'Sariya', unit: 'ton', re: /\b(sariya|saria|sarya|sariye|tmt|steel|rod|rods|bar|bars)\b/ },
  { key: 'ret', label: 'Ret', unit: 'trolley', re: /\b(ret|reti|rait|badarpur|sand|balu|baalu)\b/ },
  { key: 'rodi', label: 'Rodi', unit: 'trolley', re: /\b(rodi|gitti|giti|aggregate|grit|crusher)\b/ },
  { key: 'eent', label: 'Eent', unit: 'nos', re: /\b(eent|int|ient|brick|bricks|itt)\b/ },
  { key: 'diesel', label: 'Diesel', unit: 'ltr', re: /\b(diesel|deisel|disel|dizel|dijal|deesal|hsd)\b/ },
];

/** Words for each unit, mapped to one spelling, with a factor into it ("kg" → ton × 0.001). */
const UNITS: [RegExp, string, number][] = [
  [/^(bags?|bori|boriyan|boriya|bora)$/, 'bori', 1],
  [/^(tons?|tonne|mt)$/, 'ton', 1],
  [/^(kg|kgs|kilo)$/, 'ton', 0.001],
  [/^(quintal|qtl)$/, 'ton', 0.1],
  [/^(trolley|trolly|trolleys|trali)$/, 'trolley', 1],
  [/^(nos|pcs|pieces?|piece)$/, 'nos', 1],
  [/^(hazar|hazaar|thousand)$/, 'nos', 1000],
  [/^(l|ltr|ltrs|litre|litres|liter|liters|lit)$/, 'ltr', 1],
];

/** Words that say a material went into the work (used / issued), not that it arrived. */
export const USED_WORDS = /\b(laga|lagi|lage|lag gaya|lag gayi|kharch|kharcha hua|kharch hua|use|used|issue|issued|khapat|khapa|nikla|nikli)\b/;

/** Used, said loosely or with a typo ("khrch hua", "JCB mein dala"): a chat line with none of these and no "aaya" says no direction. */
export const USE_SAID_RE =
  /\b(laga|lagi|lage|lag|kharch\w*|khrch\w*|kharc\w*|use|used|issue|issued|khapat|khapa|nikla|nikli|nikala|dala|daala|dali|dale|daal|daali|consumed?|chala|chali)\b/;
/** Arrived: "aaya", "mila", "aa gaya". */
export const IN_SAID_RE = /\b(aaya|aya|aaye|aayi|aai|aa gaya|aa gayi|aa gaye|mila|mile|received|recd|arrived|delivered|kharida|kharide)\b/;

/** Words that name a stock material, for spotting stock questions and use entries. */
export const STOCK_MATERIAL_RE = new RegExp(MATERIALS.map((m) => m.re.source).join('|'));

/** "UltraTech PPC" → cement; anything else keeps its own name. */
export function materialKey(name: string): { key: string; label: string; unit: string | null } {
  const t = ` ${name.toLowerCase()} `;
  const m = MATERIALS.find((x) => x.re.test(t));
  if (m) return { key: m.key, label: m.label, unit: m.unit };
  const label = titleCase(name.trim().split(/\s+/).slice(0, 3).join(' ')) || 'Maal';
  return { key: label.toLowerCase(), label, unit: null };
}

/** A quantity in the unit its material's stock is kept in (5000 kg of sariya → 5 ton). */
export function normQty(key: string, qty: number, unit?: string | null): { qty: number; unit: string } {
  const u = (unit ?? '').toLowerCase().trim();
  const hit = UNITS.find(([re]) => re.test(u));
  const base = MATERIALS.find((m) => m.key === key)?.unit;
  if (hit && (!base || hit[1] === base)) return { qty: round3(qty * hit[2]), unit: hit[1] };
  return { qty, unit: base ?? (u || 'nos') };
}

export function round3(n: number) {
  return Math.round(n * 1000) / 1000;
}

export function qtyText(n: number, unit: string) {
  return `${Number.isInteger(n) ? n : round3(n)} ${unit}`;
}

/** "2026-10-05" → "05 Oct". */
export function dayLabel(dateKey?: string | null): string {
  if (!dateKey) return '  ?   ';
  const d = new Date(`${dateKey}T12:00:00+05:30`);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'Asia/Kolkata' });
}

export interface RowCheck {
  /** Balance from the row's own numbers: previous balance + received − used (null if unknown). */
  expected: number | null;
  /** Balance written on the page. */
  written: number | null;
  ok: boolean;
}

/**
 * Checks each row against the one before. A row is judged from the previous row's written
 * balance, so one misread number flags one row, not every row after it.
 */
export function checkRows(rows: RegisterRow[]): RowCheck[] {
  let prev: number | null = null;
  return rows.map((r) => {
    const written = r.balance ?? null;
    let expected: number | null = null;
    if (r.opening != null) expected = r.opening;
    else if (prev != null) expected = round3(prev + (r.received ?? 0) - (r.used ?? 0));
    prev = written ?? expected;
    return { expected, written, ok: written == null || expected == null || Math.abs(written - expected) < 0.01 };
  });
}

/** Rows whose written balance doesn't add up, as "05 Oct: likha 45, hisaab se 50". */
export function mismatchLines(rows: RegisterRow[], unit: string, lang: Lang = DEFAULT_LANG): string[] {
  const t = STOCK(lang);
  return checkRows(rows).flatMap((c, i) => (c.ok ? [] : [t.mismatch(dayLabel(rows[i].dateKey), qtyText(c.written!, unit), qtyText(c.expected!, unit))]));
}

/** The page as a fixed-width table (WhatsApp shows ``` text in monospace). */
export function registerTable(rows: RegisterRow[], lang: Lang = DEFAULT_LANG): string {
  const cell = (n: number | null | undefined, w: number) => (n == null ? '–' : String(round3(n))).padStart(w);
  const lines = rows.map((r) => {
    const date = dayLabel(r.dateKey).padEnd(6);
    if (r.opening != null) return `${date}   OB     –  ${cell(r.opening, 5)}`;
    return `${date} ${cell(r.received, 4)}  ${cell(r.used, 4)}  ${cell(r.balance, 5)}`;
  });
  return ['```', STOCK(lang).tableHead, ...lines, '```'].join('\n');
}

/** What a row says, for list pickers: "05 Oct · aaya 200, kharch 155". */
export function rowLabel(r: RegisterRow, lang: Lang = DEFAULT_LANG): string {
  const t = STOCK(lang);
  const parts = [
    r.opening != null ? t.rowOpening(round3(r.opening)) : '',
    r.received ? t.rowReceived(round3(r.received)) : '',
    r.used ? t.rowUsed(round3(r.used)) : '',
    r.balance != null && r.opening == null ? t.rowBalance(round3(r.balance)) : '',
  ].filter(Boolean);
  return `${dayLabel(r.dateKey)} · ${parts.join(', ') || t.rowEmpty}`;
}

/** Register fields a user can correct, with how a button names them (Hinglish; `STOCK(lang).fields` for others). */
export const ROW_FIELDS = { opening: 'Opening', received: 'Aaya', used: 'Kharch', balance: 'Bacha' } as const;
export type RowField = keyof typeof ROW_FIELDS;

/**
 * "Diesel issue report", "diesel consumption", "kitne litre diesel use hua": a report of one material's
 * use in its own unit. Words only a quantity report uses; "kharcha" / "laga" can mean rupees, so they stay out.
 */
export const USE_REPORT_RE = /\b(issue|issued|consumption|consumed?|usage|use|used|litres?|liters?|ltrs?)\b/;
