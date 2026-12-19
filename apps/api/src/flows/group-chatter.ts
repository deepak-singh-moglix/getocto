import { Intent, Interpretation } from '../common/types';

/**
 * Guards for group chats: people plan, chat and joke there, and OCTO should only record what
 * happened. Each guard looks at the text a person typed (not photos, which are entries anyway).
 */

/** Entries that record something that already happened, so a plan for later is not one of them. */
const RECORDS_THE_PAST: Intent[] = [
  'EXPENSE',
  'MATERIAL_RECEIPT',
  'PROGRESS_UPDATE',
  'ATTENDANCE',
  'IMPREST_CREDIT',
  'TRANSFER',
  'RENTAL_START',
  'RENTAL_RETURN',
];

/** Hindi/Hinglish future tense ("aayenge", "hoga", "denge", "karungi") and plain English future words. */
const FUTURE =
  /\b\w+(?:enge|engi|ega|egi|oge|ogi|unga|ungi)\b|\b(?:hoga|hogi|honge|will|tomorrow|parso|parson|agle (?:din|hafte|week|mahine)|kal se|kal subah|kal shaam)\b/i;

/** Words that say it already happened ("aa gaye", "diye", "ho gaya", "received"). */
const DONE =
  /\b(?:aaya|aayi|aaye|aa gaya|aa gayi|aa gaye|aya|ayi|aaye the|diya|diye|dia|de diya|de diye|bheja|bheje|bheji|mila|mili|mile|laga|lagi|lage|kiya|kiye|kar diya|kar diye|hua|hui|hue|ho gaya|ho gayi|ho gaye|hogaya|ho gya|ho gyi|paid|received|delivered|done|completed?|finished)\b/i;

/** "kal 100 log aayenge", "kal 5000 denge": a plan for later, not an entry. */
export function isPlan(text: string) {
  return FUTURE.test(text) && !DONE.test(text);
}

/** "kal 100 log aayenge" is not a ₹100 expense. */
export function looksLikeMoney(text: string, interp: Interpretation) {
  const t = text.toLowerCase();
  const known = interp.expense?.items.some((i) => i.category !== 'OTHER');
  return (
    !!known ||
    /₹|\brs\.?\b|rupa?y|rupees?|\/-|\b\d+\s*(k|hazar|hazaar)\b|\b(diye|diya|dia|bheje|bheja|paid|kharch|kharcha|bill|payment)\b|\d+\s*(ka|ki|ke)\b/.test(t)
  );
}

/** "kal slab casting hai" is a plan, not work done. */
export function looksLikeProgress(text: string, interp: Interpretation) {
  const p = interp.progress;
  if (p?.mistriCount || p?.beldarCount || p?.otherLabourCount) return true;
  return /\b(complete|completed|ho gaya|ho gayi|ho gaye|hogaya|hogyi|ho gya|ho gyi|hua|hui|hue|done|finish|finished|khatam|poora|pura|lag gaya|lag gayi|ban gaya|ban gayi|dal gaya|dal gayi)\b/i.test(
    text,
  );
}

/**
 * Should OCTO act on a group message nobody @-mentioned it in? Only for entries, and not for
 * plans, chatter that merely contains a number, or photos it could not read.
 */
export function isGroupEntry(interp: Interpretation, text: string, isImage: boolean, entryIntents: Intent[]) {
  if (!entryIntents.includes(interp.intent) && !(interp.intent === 'PAYEE_TOTAL' && interp.query?.name)) return false;
  if (isImage) return interp.intent !== 'UNKNOWN';
  if (RECORDS_THE_PAST.includes(interp.intent) && isPlan(text)) return false;
  if (interp.intent === 'EXPENSE' && !looksLikeMoney(text, interp)) return false;
  if (interp.intent === 'PROGRESS_UPDATE' && !looksLikeProgress(text, interp)) return false;
  return true;
}
