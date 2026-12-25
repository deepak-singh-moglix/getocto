import { Intent } from '../common/types';

/*
 * Tap toolkit: what lets a chat step offer a button instead of asking for typed words.
 *
 *  - `go:<INTENT>` button ids start an intent with no words, as if the user had said it.
 *    Only intents in TAP_INTENTS may be started this way: each of them asks for whatever it
 *    still needs (a dealer, a worker, a site) with a picker of its own.
 *  - parseAmount() reads the one thing a tap cannot give: a rupee amount typed or spoken
 *    after "Doosra amount" / "Amount badlo".
 */

/** Intents a button may start with no details. Add one only if its flow asks for what is missing. */
export const TAP_INTENTS: ReadonlySet<Intent> = new Set<Intent>([
  'REPORT',
  'BALANCE',
  'PENDING_TAGS',
  'DEALER_KHATA',
  'HAFTA',
  'BUDGET_STATUS',
  'DASHBOARD',
  'ADD_SITE',
  'SWITCH_SITE',
  'LIST_SITES',
  'MATERIAL_RECEIPT',
  'STOCK',
  'LANGUAGE',
  'SUBSCRIPTION',
  'HELP',
]);

/** Button id that starts `intent` ("go:REPORT"). */
export function goId(intent: Intent): string {
  return `go:${intent}`;
}

export function isTapIntent(s: string): s is Intent {
  return TAP_INTENTS.has(s as Intent);
}

const MULTIPLIER: Record<string, number> = { k: 1e3, hazar: 1e3, hazaar: 1e3, hajar: 1e3, thousand: 1e3, l: 1e5, lakh: 1e5, lac: 1e5, lakhs: 1e5 };
const AMOUNT_RE =
  /^(?:bas|sirf|total)?\s*(?:rs\.?|₹|inr)?\s*(\d[\d,]*(?:\.\d+)?)\s*(k|hazaa?r|hajar|thousand|lakhs?|lac|l)?\s*(?:rs\.?|rupaye|rupees?|rupay|\/-)?\s*(?:tha|thi|hai|diye|diya|de diye)?\s*$/i;

/**
 * A rupee amount said on its own: "3500", "₹3,500", "3.5k", "35 hazar", "1.2 lakh", "3500 tha".
 * Anything with other words is not an answer to "kitna?" (null), so it is read as a new message.
 */
export function parseAmount(text: string | null | undefined): number | null {
  const m = (text ?? '').trim().match(AMOUNT_RE);
  if (!m) return null;
  const base = Number(m[1].replace(/,/g, ''));
  const unit = m[2]?.toLowerCase();
  const n = Math.round(base * (unit ? (MULTIPLIER[unit] ?? MULTIPLIER[unit.replace(/s$/, '')] ?? 1) : 1));
  return Number.isFinite(n) && n > 0 && n < 1e9 ? n : null;
}
