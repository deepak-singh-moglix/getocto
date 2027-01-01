import { ImageKind, Interpretation } from '../common/types';
import { fuzzyPick, titleCase } from '../common/util';
import { AiContext, AiEngine, AiInput } from './ai.types';
import {
  CATEGORY_WORDS,
  NOT_A_NAME,
  QTY_RE,
  amountsIn,
  bareContact,
  budgetIntent,
  imageKindFromCaption,
  paidToOf,
  parseAttendance,
  parseExpense,
  parseIndent,
  parseMaterial,
  parseMaterialQuery,
  parsePayeeQuery,
  parseProgress,
  parseUpi,
  periodOf,
  phaseBIntent,
  preNormalize,
  tradeIntent,
} from './heuristic.parse';
import { parseRegister, stockQuestion, stockUsed } from './heuristic.stock';

/** A whole word or phrase, as a regex: "Sector 57" matches "sector 57" but not "sector 570". */
const wordRe = (name: string, flags = '') => new RegExp(`\\b${name.toLowerCase().replace(/[^a-z0-9 ]/g, '.')}\\b`, flags);
/** The text without the site name: a scope, never part of a material, person or dealer. */
const withoutSite = (t: string, siteName: string | null) => (siteName ? t.replace(wordRe(siteName), ' ') : t);

/** One message being read: the lower-cased text and what is already known about it. */
interface Reading {
  t: string;
  raw: string;
  hasImage: boolean;
  imageKind: ImageKind | null;
  siteName: string | null;
  ctx: AiContext;
}
type Stage = (m: Reading) => Partial<Interpretation> | null | undefined;

/** A typed register page (or photo caption), and "cement kitna bacha". Before questions: "site pe kitna cement bacha" is stock, not cash. */
const stockStage: Stage = ({ t, raw, hasImage, ctx }) => {
  const register = parseRegister(raw, ctx.today);
  if (register) return { intent: 'STOCK_REGISTER', register, imageKind: hasImage ? 'REGISTER' : null };
  return hasImage ? null : stockQuestion(t);
};

/** "aaj 50 bori cement laga": use, before deliveries and expenses read the same words. */
const stockUsedStage: Stage = ({ t, hasImage }) => (hasImage ? null : stockUsed(t));

const MATERIAL_WORD_RE = CATEGORY_WORDS.find(([c]) => c === 'MATERIAL')![1];

/** Questions about money and stock. Before commands: "report btao kisko kitna diya" is a payee breakdown. */
const questionStage: Stage = (m) => {
  if (m.hasImage) return null;
  const q = m.siteName ? withoutSite(m.t, m.siteName).replace(/\s+/g, ' ') : m.t;
  const budget = budgetIntent(q);
  if (budget) return budget;
  const special = phaseBIntent(q, m.raw, m.ctx);
  if (special) return special;
  // "Raju ke paas kitna cash bacha hai (aur aaj total kharcha)?"
  const holder = q.match(/\b([a-z]+(?: [a-z]+)?)\s+(?:ke paas|ke pass|ke pas|pe|par)\s+(?:abhi\s+)?(?:kitna|kitne|kitni)\b/);
  if (holder && /\b(cash|paisa|paise|imprest|bacha|bache|bachi|baaki|baki|left)\b/.test(q)) {
    const name = holder[1]
      .split(' ')
      .filter((w) => !NOT_A_NAME.has(w))
      .join(' ');
    return { intent: 'BALANCE', query: { name: name ? titleCase(name) : null, period: 'ALL' } };
  }
  if (/\b(engineers?|supervisors?|sab|kis kis|kiske)\b.*\b(paas|pass)\b.*\b(cash|paisa|bacha)\b/.test(q)) return { intent: 'BALANCE' };
  const matQuery = parseMaterialQuery(q);
  if (matQuery) return { intent: 'MATERIAL_TOTAL', query: matQuery };
  const query = parsePayeeQuery(q);
  if (query) return { intent: 'PAYEE_TOTAL', query };
  return spendQuestion(q, m.raw);
};

/**
 * "kitna kharcha hua is mahine" / "aaj ka kharcha": a spend question (no amount in it), never a
 * work note or an expense. Today → the day's report; a period or "total / ab tak" → spend by payee.
 */
function spendQuestion(q: string, raw: string): Partial<Interpretation> | null {
  const spendWord = /\b(kharcha|kharche|kharch|kharchaa|spend|spent|expenses?)\b/;
  const asking = /\b(kitna|kitne|kitni|kitnaa|kul|total|how much)\b/.test(q) || /\b(ka|ki|ke) (kharcha|kharche|kharch)\b/.test(q) || /\?\s*$/.test(raw);
  if (/\d/.test(q) || !spendWord.test(q) || !asking) return null;
  const period = periodOf(q);
  const wide = period !== 'TODAY' && (period !== 'ALL' || /\b(total|kul|ab tak|abhi tak|till now|so far)\b/.test(q));
  return wide ? { intent: 'PAYEE_TOTAL', query: { name: null, period } } : { intent: 'REPORT' };
}

/*
 * "English", "Talk to me in English", "Hinglish mein bolo", "language": the bot's reply language,
 * answered by the rules (no model). A message counts only when every other word is filler, so
 * "English cement 50 bori aaya" or "hindi teacher ko 500 diye" stays what it is.
 */
const LANG_WORDS: Record<string, 'en' | 'hinglish'> = { english: 'en', angrezi: 'en', angreji: 'en', hinglish: 'hinglish', hindi: 'hinglish' };
const LANG_ASK = new Set(['language', 'lang', 'bhasha', 'bhaasha']);
const LANG_FILLER = new Set(
  (
    'talk speak reply replies respond answer write chat message msg to me with in please pls plz can could you u i want prefer ' +
    'only from now on use switch change set the bot octo ji bhai sir hi hello mode language lang bhasha bhaasha ' +
    'mein me main mai baat karo kro karein kariye kijiye kar karna bolo bol likho likhna ab se sirf chahiye mujhse humse hamse mujhe jawab do dena dijiye aap badlo badal'
  ).split(' '),
);

/** The language a message asks for: 'en' / 'hinglish', null for "which one?", undefined when it is not a language switch. */
export function languageCommand(text: string): 'en' | 'hinglish' | null | undefined {
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  if (!words.length || words.length > 8) return undefined;
  const asked = [...new Set(words.filter((w) => LANG_WORDS[w]).map((w) => LANG_WORDS[w]))];
  if (asked.length > 1 || !words.every((w) => LANG_WORDS[w] || LANG_FILLER.has(w))) return undefined;
  if (asked.length === 1) return asked[0];
  return words.some((w) => LANG_ASK.has(w)) ? null : undefined;
}

export const isLanguageCommand = (text: string) => languageCommand(text) !== undefined;

/** "menu", "hi", "help": always the menu, whatever the chat before it was about. */
export const GREETING_RE = /^\s*(help|madad|menu|\?|hi|hello|hey|namaste|namaskar|start)\s*!?\s*$/i;

/** "subscription", "mera plan", "octo bill", "renew": OCTO's own subscription (never a dealer's bill). */
export const SUBSCRIPTION_RE = /^\s*(subscription|subscribe|my plan|mera plan|plan|billing|octo (?:bill|payment|subscription|plan)|renew|recharge)\s*\??\s*$/;

/** "cancel subscription", "auto-pay band karo", "octo plan stop": stop OCTO's own auto-pay (never "cancel last"). */
export const CANCEL_SUBSCRIPTION_RE =
  /\b(cancel|band|bandh|stop|rok|roko|khatam|hatao)\b.*\b(subscription|auto-?pay)\b|\b(subscription|auto-?pay)\b.*\b(cancel|band|bandh|stop|rok|roko|khatam|hatao)\b|^\s*(unsubscribe|octo (?:band|bandh|stop|cancel)(?: karo| kar do)?)\s*$/;

/** In a subscription message: the owner wants to stop it ("i want to cancel", "band karo"). */
export const STOP_WISH_RE = /\b(cancel|band|bandh|stop|rok|roko|khatam|unsubscribe|nahi chahiye)\b/i;

/** "Malik summary dedo", "summary bhejo", "pdf chahiye": the day's report, asked in a sentence. */
export const SUMMARY_ASK_RE =
  /\b(malik|owner)\s+summ?ary\b|\b(summ?ary|report|pdf)\s+(de|dedo|de do|dijiye|do|bhejo|bhej do|bhejiye|chahiye|chaiye|send|please)\b/;

/** "can we talk?", "baat karni hai", "mujhe call karo": a person at OCTO, not the bot. */
export const TALK_RE =
  /\b(can we talk|can i talk|talk to (?:someone|a person|a human|the team|you)|call me|baat karni|baat karna|baat ho sakti|baat kar sakte|customer care|helpline)\b|^\s*(?:please\s+|pls\s+)?(?:mujhe\s+|hume\s+)?call\s+(?:karo|kijiye|kar do|kariye|karein)\s*[.!?]*\s*$/;

/** Exact-ish one-word commands. */
const commandStage: Stage = ({ t }) => {
  if (/^\s*(undo|cancel last|delete last|galat entry|last entry hatao|hatao)\s*$/.test(t)) return { intent: 'UNDO' };
  if (/^\s*(report|hisaab|hisab|hisaab do|summary|aaj ka hisaab|daily report)\b/.test(t) || SUMMARY_ASK_RE.test(t)) return { intent: 'REPORT' };
  if (/^\s*(balance|bal|kitna bacha|bacha|cash balance|imprest)\s*\??\s*$/.test(t)) return { intent: 'BALANCE' };
  if (/^\s*(sites?|meri sites|site list)\s*$/.test(t)) return { intent: 'LIST_SITES' };
  if (/^\s*(pending|untagged|tag|pending tag)\s*$/.test(t)) return { intent: 'PENDING_TAGS' };
  if (SUBSCRIPTION_RE.test(t) || CANCEL_SUBSCRIPTION_RE.test(t)) return { intent: 'SUBSCRIPTION' };
  if (isLanguageCommand(t)) return { intent: 'LANGUAGE', language: languageCommand(t) ?? null };
  if (TALK_RE.test(t)) return { intent: 'TALK_TO_TEAM' };
  if (GREETING_RE.test(t)) return { intent: 'HELP' };
  return null;
};

/** "500 nahi 400 tha" / "galti se 400 tha". */
const correctionStage: Stage = ({ t }) => {
  const corr = t.match(/(\d+(?:\.\d+)?)\s*(?:nahi|nhi|nahin|not|no)\s*,?\s*(\d+(?:\.\d+)?)\s*(?:tha|thi|the|hai|was|hona chahiye|kar do|kardo)?/);
  if (corr) return { intent: 'CORRECTION', correction: { oldAmount: +corr[1], newAmount: +corr[2] } };
  const corr2 = t.match(/(?:galti|galat|wrong|sahi)\b.*?(\d+(?:\.\d+)?)\s*(?:tha|thi|hai|was)/);
  if (corr2) return { intent: 'CORRECTION', correction: { newAmount: +corr2[1] } };
  return null;
};

/** Switch site, add a site, a supervisor, a dealer, or a bare "name number" contact. */
const setupStage: Stage = ({ t, raw, siteName }) => {
  const sw = t.match(/^\s*(?:switch site|site switch|site badlo|site change|change site)\s*(.*)$/);
  if (sw) return { intent: 'SWITCH_SITE', siteName: sw[1]?.trim() || siteName };
  const addSite = raw.match(/^\s*(?:add site|new site|naya site|nayi site|site add)\s+(.+)$/i);
  if (addSite) return { intent: 'ADD_SITE', newSiteName: addSite[1].trim() };
  const addSup = raw.match(/^\s*add\s+(?:supervisor|engineer|site engineer|munshi|manager)\s+(.+?)\s+(\+?[\d\s-]{10,15})\s*(.*)$/i);
  if (addSup)
    return { intent: 'ADD_SUPERVISOR', person: { name: addSup[1].trim(), phone: addSup[2].replace(/\D/g, '') }, siteName: addSup[3]?.trim() || siteName };
  const addDealer = raw.match(/^\s*add\s+(?:dealer|supplier|vendor)\s+(.+?)\s+(\+?[\d\s-]{10,15})\s*$/i);
  if (addDealer) return { intent: 'ADD_DEALER', person: { name: addDealer[1].trim(), phone: addDealer[2].replace(/\D/g, '') } };
  // Just a name and a number ("Raj 8737836035"): a new contact of unknown kind; the router asks which.
  const bare = bareContact(raw);
  return bare ? { intent: 'ADD_DEALER', person: bare } : null;
};

/** A UPI screenshot caption or UPI text. */
const upiStage: Stage = ({ t, raw, hasImage, imageKind }) => {
  if (imageKind !== 'UPI_SCREENSHOT' && !/\b(upi|utr|gpay|phonepe|paytm)\b/.test(t)) return null;
  const upi = parseUpi(raw, t);
  return upi ? { intent: 'UPI_PAYMENT', imageKind: hasImage ? 'UPI_SCREENSHOT' : null, upi } : null;
};

/** "diya / diye / diay / dia / de diye / dediya / bheja / bhja": gave, with the usual typos. */
export const GIVE_RE = /\b(gave|given|give|transfer|imprest|advance|d[iy]{1,2}[aey]{1,2}|dia|de ?d[iy]+[aey]*|bhe?j[ae]?|bheji|bhej ?d[iy]+[aey]*)\b/;
/** "supervisor / supervisior / suprvisor / spervisor / engineer / munshi". */
export const ROLE_RE = /\b(su?p[ae]?r?v[aei]*[sz][aeiou]*r|engg?[iey]*n[iey]+r|munshi|munsi)\b/;
/** The sender took or brought cash: "le ke aaya / leke aya / le aaya / laya / nikala / mile". */
export const BROUGHT_RE = /\b(le ?ke ?a+y[ae]|le ?a+y[ae]|la+y[ae]|le ?ke ?ga+y[ae]|le ?ga+y[ae]|nikal[ae]|mil[aei]|mile)\b/;
const CASH_FOR_SITE_RE = /\b(site|cash|nakad|paise|paisa|kharche?)\b/;

/** Cash handed over to spend later: to an engineer, to someone named as a supervisor, or the sender's own. */
const imprestStage: Stage = ({ t, ctx }) => {
  const amt = amountsIn(t);
  if (!amt.length) return null;
  // "5000 site le ke aaya": own cash, not spending. A thing bought ("diesel laya", "cement aaya") is not.
  if (BROUGHT_RE.test(t) && CASH_FOR_SITE_RE.test(t) && !GIVE_RE.test(t) && !CATEGORY_WORDS.some(([, re]) => re.test(t)))
    return { intent: 'IMPREST_CREDIT', imprest: { personName: null, amount: amt[0], self: true } };
  if (ctx.role !== 'OWNER' || !GIVE_RE.test(t)) return null;
  const person = fuzzyPick(t, ctx.engineers, (e) => [e]);
  if (person && t.includes(person.toLowerCase().split(' ')[0])) return { intent: 'IMPREST_CREDIT', imprest: { personName: person, amount: amt[0] } };
  // "5000 navdeep supervisor ko diya": someone named as a supervisor but not on the team; the flow asks.
  const named = t.match(new RegExp(`\\b([a-z]{3,})\\s+${ROLE_RE.source}`));
  return named && !NOT_A_NAME.has(named[1]) ? { intent: 'IMPREST_CREDIT', imprest: { personName: titleCase(named[1]), amount: amt[0] } } : null;
};

/** A haazri caption on a labour photo. */
const attendanceStage: Stage = ({ t, hasImage }) =>
  hasImage && /\b(haazri|hazri|haziri|hajri|attendance|labour photo)\b/.test(t)
    ? { intent: 'ATTENDANCE', imageKind: 'SITE_PHOTO', attendance: parseAttendance(t) }
    : null;

/** Inter-site transfer: "40 bori cement Jhatikara se Sector 57 bheja". */
const transferStage: Stage = ({ t, ctx }) => {
  const sitesIn = [...ctx.sites, ...(ctx.otherSites ?? [])].filter((s) => wordRe(s).test(t));
  if (sitesIn.length < 2 || !/\b(bheja|bheji|bheje|bhej diya|bhej diye|bhijwaya|shift|shifted|transfer|le gaye|le gaya|gaya|gayi)\b/.test(t)) return null;
  const order = sitesIn.sort((a, b) => t.indexOf(a.toLowerCase()) - t.indexOf(b.toLowerCase()));
  const fromSe = t.match(new RegExp(`(${sitesIn.map((x) => x.toLowerCase().replace(/[^a-z0-9 ]/g, '.')).join('|')})\\s+se\\b`))?.[1];
  const from = sitesIn.find((x) => x.toLowerCase() === fromSe) ?? order[0];
  const to = sitesIn.find((x) => x !== from)!;
  let rest = t;
  for (const x of sitesIn) rest = rest.replace(wordRe(x, 'g'), ' ');
  const material = parseMaterial(rest.replace(/\b(se|ko|bheja|bheji|bheje|bhej diya|shift|transfer)\b/g, ' '), []);
  return material ? { intent: 'TRANSFER', siteName: from, material: { ...material, dealerName: null }, transfer: { fromSite: from, toSite: to } } : null;
};

const RENT_ITEM = /\b(shuttering|plate|plates|prop|props|jack|jacks|mixer|machine|scaffold|scaffolding|ballie|balli|vibrator|lift|crane|jcb)\b/;

/** Rentals: "120 shuttering plate kiraye pe aayi 5 rupaye roz" / "plate wapas kar di". */
const rentalStage: Stage = ({ t }) => {
  if (!RENT_ITEM.test(t)) return null;
  if (/\b(wapas|vapas|return|returned|lauta|lautaya|lauta di|wapis)\b/.test(t))
    return { intent: 'RENTAL_RETURN', rental: { item: titleCase(t.match(RENT_ITEM)![1]) } };
  if (!/\b(kiraye|kiraya|kiraaye|rent|hire|bhade|bhaade|bhada)\b/.test(t)) return null;
  const qty = t.match(/(\d+)\s*(?:pcs|piece|nos|no|shuttering|plate|plates|prop|props|jack|jacks|mixer|machine)/)?.[1];
  const rate = t.match(/(\d+(?:\.\d+)?)\s*(?:rs|rupaye|rupay|₹)?\s*(?:roz|rozana|per day|\/day|din|daily|pratidin)/)?.[1];
  // Vendor: the words just before the last "se", after the rate ("… 5 rupaye roz Sharma Shuttering se").
  const vendorRaw = t.match(/(?:roz|rozana|per day|din|daily|aayi|aaya|aaye|liya|li|pe|par)\s+([a-z][a-z ]{1,30}?)\s+se\b/)?.[1];
  const vendor = vendorRaw
    ?.split(' ')
    .filter((w) => w && !/^(kiraye|kiraya|pe|par|aayi|aaya|aaye|roz|rupaye|rs)$/.test(w))
    .join(' ');
  const item = /\b(plate|plates)\b/.test(t) ? 'Shuttering plate' : titleCase(t.match(RENT_ITEM)![1]);
  return {
    intent: 'RENTAL_START',
    rental: { item, qty: qty ? +qty : 1, unit: 'pcs', ratePerDay: rate ? +rate : null, vendor: vendor ? titleCase(vendor) : null },
  };
};

/** An indent: material requested, not arrived. */
const indentStage: Stage = ({ t, siteName, ctx }) => {
  const wantVerb =
    /\b(chahiye|chaiye|chahie|chaahiye|mangwana|mangana|mangwa do|mangwao|mangwa lo|bhejo|bhej do|bhijwa do|bhijwao|order karo|order kar do|order dena|khatam)\b/.test(
      t,
    );
  if (!wantVerb || !MATERIAL_WORD_RE.test(t) || /\b(kitna|kitne|kya)\b/.test(t)) return null;
  const material = parseIndent(withoutSite(t, siteName), ctx.dealers);
  return material ? { intent: 'INDENT', material } : null;
};

/** Word-bounded: "Rakesh Traders" ends in "rs" but is not rupees. */
const hasMoney = (t: string) => amountsIn(t).length > 0 && /\b(rs|rupaye|rupay|rupees|ka|ki|ke)(?=\b|\d)|\/-|₹/.test(t);

/** A material receipt: something arrived at site. */
const receiptStage: Stage = ({ t, hasImage, imageKind, siteName, ctx }) => {
  const deliveryVerb =
    /\b(aaya|aya|aatya|aaye|aayi|aai|aa gaya|aa gayi|aagya|aagyi|leke|le aaya|le aaye|lekar|mangaya|mangwaya|received|delivered|delivery|unload|utra|utri|gaadi aayi)\b/.test(
      t,
    );
  // "200 bags cement from Rakesh Traders challan 4471": a challan number is not an amount.
  const challanLine = /\b(challan|bilty)\b/.test(t) && new RegExp(QTY_RE.source).test(t);
  if (!(((deliveryVerb || challanLine) && MATERIAL_WORD_RE.test(t) && !hasMoney(t)) || imageKind === 'CHALLAN')) return null;
  // The site name isn't part of the material ("2 trolley ret aa gayi Jhatikara").
  const material = parseMaterial(withoutSite(t, siteName), ctx.dealers);
  return material ? { intent: 'MATERIAL_RECEIPT', imageKind: hasImage ? 'CHALLAN' : null, material } : null;
};

const PROGRESS_QUESTION_RE = /\?|\b(batao|bataiye|batayein|bata do|kitna|kitne|kitni|kaisa|kaisi|kya hua|status|how much|how many|what)\b/;

/** Work done or a labour count, with no money in it. */
const progressStage: Stage = ({ t, hasImage }) => {
  const progressWords =
    /\b(kaam|work|complete|completed|ho gaya|ho gayi|hua|plaster|slab|shuttering|brickwork|brick work|chinai|casting|sqft|sq ft|rft|progress|khudai|excavation|pcc|rcc|column|beam|flooring|tiling|labour count)\b/.test(
      t,
    );
  const headcount = /(\d+)\s*(mistri|mistry|mason|beldar|beldaar|helper|mazdoor|majdoor|karigar)/.test(t);
  // "aaj ka progress batao?" asks about the day; it reports nothing.
  if (!(progressWords || headcount) || hasMoney(t) || PROGRESS_QUESTION_RE.test(t)) return null;
  return { intent: 'PROGRESS_UPDATE', imageKind: hasImage ? 'SITE_PHOTO' : null, progress: parseProgress(t) };
};

const expenseStage: Stage = ({ t, hasImage, imageKind }) => {
  const expense = parseExpense(t);
  if (!expense) return null;
  expense.paidTo = paidToOf(t);
  return { intent: 'EXPENSE', imageKind: hasImage ? (imageKind ?? 'PARCHI') : null, expense };
};

/** Tried in this order; the first stage that recognises the message wins. */
const STAGES: Stage[] = [
  stockStage,
  questionStage,
  commandStage,
  correctionStage,
  setupStage,
  upiStage,
  imprestStage,
  attendanceStage,
  transferStage,
  rentalStage,
  stockUsedStage,
  indentStage,
  receiptStage,
  progressStage,
  expenseStage,
];

export class HeuristicEngine implements AiEngine {
  readonly name = 'heuristic';

  async interpret(input: AiInput, ctx: AiContext): Promise<Interpretation> {
    const raw = (input.text || input.transcriptHint || '').trim();
    const hasImage = !!input.images?.length;
    const base: Interpretation = { intent: 'UNKNOWN', confidence: 0.5, engine: this.name, transcript: input.audio ? (input.transcriptHint ?? null) : null };

    if (!raw) {
      if (input.audio) return { ...base, reply: 'NO_TRANSCRIPT' };
      if (hasImage) return { ...base, imageKind: null, ocrConfidence: 0 };
      return base;
    }

    const t = preNormalize(raw);
    const siteName = ctx.sites.find((s) => wordRe(s).test(t)) ?? null;
    const imageKind = hasImage ? imageKindFromCaption(t) : null;
    const out = (o: Partial<Interpretation>): Interpretation => ({ ...base, siteName, imageKind, ocrConfidence: hasImage ? 0.9 : null, confidence: 0.8, ...o });

    // A trade subcontractor's chat: work updates, measurements, payout requests.
    if (ctx.role === 'TRADE') return out(tradeIntent(t));

    const reading: Reading = { t, raw, hasImage, imageKind, siteName, ctx };
    for (const stage of STAGES) {
      const hit = stage(reading);
      if (hit) return out(hit);
    }
    if (hasImage && imageKind === 'SITE_PHOTO') return out({ intent: 'PROGRESS_UPDATE', progress: { work: [] } });
    return out({ intent: 'UNKNOWN', confidence: 0.2 });
  }
}
