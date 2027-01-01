import { ExpenseItem, Interpretation } from '../common/types';

/** An expense with the same total from the same person and site within this time is asked about before saving. */
export const REPEAT_WINDOW_MS = 2 * 60 * 60_000;
export const REPEAT_ADD_RE = /^(haan|han|ha|yes|naya|nayi|new|alag|add|save)\b/i;
export const REPEAT_SKIP_RE = /^(nahi|nhi|nahin|no|wahi|wohi|same|skip|chhodo|mat)\b/i;

/** An expense waiting for an answer ("new or the same one?", "spent, or only cash?"). */
export interface PendingExpense {
  siteId: string;
  items: ExpenseItem[];
  paidTo: string | null;
  mediaIds: string[];
  how: 'explicit' | 'only' | 'active';
  /** The message the expense came from, when saved later from a button. */
  sourceId?: string | null;
}

export const sumOf = (items: ExpenseItem[]) => items.reduce((a, b) => a + b.amount, 0);

/**
 * Cash that may not be spending, asked about before anything is saved:
 * - team: the owner gave cash to someone who is not on the team ("5000 navdeep supervisor ko diya")
 * - own:  the owner carried their own cash to the site ("5000 site le ke aaya")
 * - got:  a supervisor says they received or brought cash for the site
 */
export type CashKind = 'team' | 'own' | 'got';

/** Which question a cash message needs, or null when it is plain site cash for a known engineer. */
export function cashKindOf(role: string, self: boolean, person: string | null, onTeam: boolean): CashKind | null {
  if (self && !person) return role === 'OWNER' ? 'own' : 'got';
  if (person && !onTeam && role === 'OWNER') return 'team';
  return null;
}

/** A typed answer to the cash question: "kharcha tha" → exp; "advance", "sirf cash", "mila" → cash. */
export function cashAnswerOf(text: string): 'exp' | 'cash' | null {
  const t = (text || '').toLowerCase().trim();
  if (/\b(nahi|nhi|na|not)\s+(kharch|kharc|kharach|expense)/.test(t) || /\b(kharch|kharc|kharach)\w*\s+(nahi|nhi|na)\b/.test(t)) return 'cash';
  if (/\b(kharch\w*|kharc\w*|kharach\w*|expense|spent|spend)\b/.test(t)) return 'exp';
  if (/\b(advance|cash|mila|mile|mili|received|got|sirf|bas|rakha|rakhe)\b/.test(t)) return 'cash';
  return null;
}

/** The items of a blurry parchi from what was typed or said after it. */
export function clarifyItems(interp: Interpretation): ExpenseItem[] {
  if (interp.expense?.items) return interp.expense.items;
  if (interp.upi) return [{ category: 'OTHER', item: interp.upi.payeeName ?? 'Parchi', amount: interp.upi.amount }];
  // The model may read "450 ka cement bori 1" as a delivery; with an amount it is the bill's total.
  const mat = interp.material;
  if (!mat?.amount) return [];
  const one = mat.items?.length === 1 ? mat.items[0] : null;
  return [
    {
      category: 'MATERIAL',
      item: mat.items?.map((i) => i.material).join(', ') || 'Material',
      qty: one ? one.qty : null,
      unit: one ? one.unit : null,
      amount: mat.amount,
    },
  ];
}
