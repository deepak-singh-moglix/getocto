import { Intent, Interpretation } from '../common/types';

/** In a group, these are acted on even without "@octo": they are the site's bookkeeping. */
export const GROUP_ENTRY_INTENTS: Intent[] = [
  'EXPENSE',
  'UPI_PAYMENT',
  'MATERIAL_RECEIPT',
  'PROGRESS_UPDATE',
  'IMPREST_CREDIT',
  'UNDO',
  'CORRECTION',
  'ATTENDANCE',
  'INDENT',
  'TRANSFER',
  'RENTAL_START',
  'RENTAL_RETURN',
  'STOCK_REGISTER',
  'STOCK_USED',
];

/** Answered in the sender's private chat when asked in a group (cash positions, admin). */
export const PRIVATE_INTENTS: Intent[] = [
  'BALANCE',
  'REPORT',
  'PENDING_TAGS',
  'LIST_SITES',
  'ADD_SITE',
  'ADD_SUPERVISOR',
  'ADD_DEALER',
  'SWITCH_SITE',
  'DEALER_KHATA',
  'HAFTA',
  'ADD_WORKER',
  'RA_BILL',
  'DASHBOARD',
];

/** Photos that are an entry of their own, never a haazri photo even while haazri is being asked. */
export const PHOTO_ENTRY_INTENTS: Intent[] = ['UPI_PAYMENT', 'MATERIAL_RECEIPT', 'STOCK_REGISTER'];

export const MENTION_RE = /@\s?octo\b/i;

/** Head count from whatever the photo reading gave (attendance, or progress labour counts). */
export function headsOf(i: Interpretation): number | null {
  if (i.attendance?.headCount) return i.attendance.headCount;
  const p = i.progress;
  const n = (p?.mistriCount ?? 0) + (p?.beldarCount ?? 0) + (p?.otherLabourCount ?? 0);
  return n || null;
}

/** What to say about a message OCTO could not open (instead of "Message khali hai"). */
export function unsupportedReply(kind: string): string {
  if (kind === 'download_failed') return '📷 Photo / file WhatsApp se download nahi ho payi. Kripya dobara bhejein.';
  if (kind === 'video') return '🎥 Video abhi save nahi hota. Kaam dikhana hai to 2-3 photo bhejein.';
  if (kind === 'sticker') return '🙂';
  return '📷 Ye message WhatsApp se poora nahi aaya (album ya forward ho sakta hai). Photos ek-ek karke bhejein, ya caption ke saath.';
}
