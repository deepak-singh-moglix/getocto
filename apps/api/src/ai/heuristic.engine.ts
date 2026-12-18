import { ExpenseCategory, ExpenseItem, ImageKind, Interpretation, MaterialItem, QueryPeriod } from '../common/types';
import { fuzzyPick, titleCase } from '../common/util';
import { AiContext, AiEngine, AiInput } from './ai.types';

/**
 * Offline rule-based reader for Hinglish site messages. It handles typed text (and the
 * browser transcript of a voice note) well enough to exercise every flow without a cloud
 * model. Images/audio without text need the LLM gateway.
 */

const CATEGORY_WORDS: [ExpenseCategory, RegExp][] = [
  ['FUEL', /\b(diesel|petrol|fuel|tel|cng)\b/],
  [
    'LABOUR',
    /\b(beldar|beldaar|mistri|mistry|labour|labor|mazdoor|majdoor|karigar|helper|mason|hafta|kharchi|dihadi|dihari|carpenter|painter|plumber|electrician|welder|tiler|chowkidar|guard)\b/,
  ],
  ['EQUIPMENT', /\b(jcb|mixer|machine|kiraya|rent|shuttering|vibrator|crane|hydra|tractor|generator|dg set|pump)\b/],
  ['TRANSPORT', /\b(tempo|truck|bhada|bhaada|freight|transport|auto|rickshaw|loading|unloading|gaadi|gadi|cartage)\b/],
  [
    'MATERIAL',
    /\b(cement|bori|bag|bags|sariya|saria|sarya|tmt|steel|rod|sand|ret|reti|badarpur|rodi|gitti|aggregate|bricks?|eent|int|ient|tiles?|pipe|wire|paint|putty|pvc|nails?|kil|binding|marble|stone|pathar|patthar|plywood|ply|hardware|fittings?|material)\b/,
  ],
  ['FOOD', /\b(chai|tea|nashta|khana|food|paani|water|samosa|lunch)\b/],
  ['PETTY', /\b(misc|petty|stationery|xerox|recharge|courier|parking|toll)\b/],
  ['PERSONAL', /\b(personal|ghar|home|family)\b/],
];

const QTY_UNITS =
  'bags?|bori|boriyan|boriya|ton|tons|tonne|mt|kg|quintal|qtl|trolley|trolly|trolleys|truck|trucks|cft|brass|pcs|nos|pieces?|piece|ft|feet|rft|sqft|ltr|litres?|liters?|l|beldar|beldaar|mistri|mistry|mazdoor|majdoor|labour|helper|karigar|bundle|bundles|coil|meter|metre|m';
const QTY_RE = new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(${QTY_UNITS})\\b`, 'g');

const FILLER =
  /\b(aaj|aj|kal|ka|ki|ke|ko|kaa|laga|lagi|lage|liya|liye|diya|diye|de|diye|aaye|aaya|aayi|aye|aya|aai|gaya|gayi|gaye|hua|hui|hue|tha|thi|the|hai|hain|rupaye|rupay|rupees?|rupiya|rs|inr|total|for|the|a|an|of|paid|ne|se|me|mein|par|pe|wala|wali|wale|abhi|bhi|or|aur|and|site)\b/g;

export function preNormalize(raw: string): string {
  let t = ` ${raw.toLowerCase()} `;
  t = t.replace(/@\s?octo\b/g, ' ');
  t = t.replace(/₹\s*/g, ' rs ');
  t = t.replace(/(\d),(?=\d)/g, '$1');
  t = t.replace(/(\d+(?:\.\d+)?)\s*(lakh|lac|lakhs)\b/g, (_, n) => String(Math.round(parseFloat(n) * 100000)));
  t = t.replace(/(\d+(?:\.\d+)?)\s*(k|hazar|hazaar|hajar|hajaar|thousand)\b/g, (_, n) => String(Math.round(parseFloat(n) * 1000)));
  t = t.replace(/\bsau\b/g, '100');
  return t.replace(/\s+/g, ' ');
}

/** Amounts in a clause: numbers with a money marker, else the largest bare number. */
function amountsIn(clause: string): number[] {
  const marked: number[] = [];
  const re = /(?:rs\.?|inr)\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*(?:\/-|rs\b|rupaye|rupay|rupees?|rupiya|ka\b|ki\b|ke\b|kaa\b)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(clause))) marked.push(parseFloat(m[1] ?? m[2]));
  if (marked.length) return marked;
  const quantities = new Set<string>();
  for (const q of clause.matchAll(QTY_RE)) quantities.add(q[1]);
  const bare = [...clause.matchAll(/\b(\d+(?:\.\d+)?)\b/g)]
    .map((x) => x[1])
    .filter((n) => !quantities.has(n) && n.length < 10)
    .map(Number)
    .filter((n) => n >= 50);
  return bare.length ? [Math.max(...bare)] : [];
}

function categoryOf(text: string): ExpenseCategory {
  for (const [cat, re] of CATEGORY_WORDS) if (re.test(text)) return cat;
  return 'OTHER';
}

function cleanItem(clause: string): string {
  const s = clause
    .replace(/(?:rs\.?|inr)\s*\d+(?:\.\d+)?/g, ' ')
    .replace(/\d+(?:\.\d+)?/g, ' ')
    .replace(FILLER, ' ')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return titleCase(s || 'Misc');
}

function splitClauses(t: string): string[] {
  return t
    .split(/\b(?:aur|and|plus|tatha|also)\b|[,;+\n]|\.\s/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseExpense(t: string): Interpretation['expense'] {
  const items: ExpenseItem[] = [];
  for (const clause of splitClauses(t)) {
    const amts = amountsIn(clause);
    if (!amts.length) continue;
    const q = [...clause.matchAll(QTY_RE)][0];
    items.push({
      category: categoryOf(clause),
      item: cleanItem(clause),
      qty: q ? parseFloat(q[1]) : null,
      unit: q ? q[2] : null,
      amount: amts.reduce((a, b) => a + b, 0),
    });
  }
  if (!items.length) {
    const amts = amountsIn(t);
    if (!amts.length) return null;
    items.push({ category: categoryOf(t), item: cleanItem(t), amount: amts[0] });
  }
  return { items, total: items.reduce((a, b) => a + b.amount, 0) };
}

const DEALER_STOP =
  /^(\d.*|bori|boriyan|boriya|bags?|ton|tons|tonne|mt|kg|quintal|qtl|trolley|trolly|truck|cft|brass|pcs|nos|pieces?|ft|feet|bundles?|coil|ltr|leke|lekar|aaj|kal|ka|ki|ke|maal|mal|saman|samaan)$/;

/** The dealer in "<qty> <unit> <material> <dealer>" (or just "<dealer>"): trailing words, up to 4. */
function dealerWordsBefore(prefix: string): string | null {
  const words = prefix.trim().split(/\s+/).filter(Boolean);
  // The first word after a quantity (and its unit) names the material, never the dealer.
  let floor = -1;
  words.forEach((w, i) => {
    if (/^\d/.test(w)) floor = i + (DEALER_STOP.test(words[i + 1] ?? '') && !/^\d/.test(words[i + 1] ?? '') ? 2 : 1);
  });
  const picked: string[] = [];
  for (let k = words.length - 1; k > floor && picked.length < 4; k--) {
    const w = words[k];
    if (DEALER_STOP.test(w) || MATERIAL_WORDS.some(([, re]) => re.test(w)) || new RegExp(FILLER.source).test(` ${w} `)) break;
    picked.unshift(w);
  }
  return picked.length && /[a-z]{2}/.test(picked.join('')) ? picked.join(' ') : null;
}

function parseMaterial(t: string, dealers: string[]): Interpretation['material'] {
  let dealerName: string | null = fuzzyPick(t, dealers, (d) => [d]) ?? null;
  if (dealerName && !new RegExp(dealerName.split(' ')[0], 'i').test(t)) dealerName = null;
  let body = t;
  const se = t.match(/(?:aaya|aya|aayi|aai|aa gaya|aa gayi|aagya|aagyi|received|delivered|aaye|utra|utri|aayi hai|aaya hai)\s+(.+?)\s+(?:se|say|sey)\b/);
  const from = t.match(/\bfrom\s+(.+?)(?=\s+(?:aaya|aya|aayi|aai|received|delivered|today|aaj|challan|truck|vehicle|$)|[,.]|$)/);
  // "Rakesh Traders se 200 bori aaya" and "200 bori cement Rakesh Traders se aaya": the dealer is
  // the last few words before "se" that are not quantity, unit or material.
  const seBefore = t.match(/^(.*?)\s+(?:se|say|sey)\s+(?:\d|aaya|aya|aatya|aayi|aai|aa\b|aa gaya|aagya)/);
  const seRaw = se ? (/\d/.test(se[1]) ? dealerWordsBefore(se[1]) : se[1]) : null;
  const raw = (seRaw ?? from?.[1] ?? (seBefore ? dealerWordsBefore(seBefore[1]) : null))?.trim() || null;
  if (raw) {
    if (!dealerName) dealerName = titleCase(raw.replace(FILLER, ' ').replace(/\s+/g, ' ').trim());
    body = t.replace(raw, ' ');
  }
  const challan = t.match(/challan\s*(?:no\.?|number|#)?\s*([a-z0-9\-/]+)/);
  const vehicle = t.match(/\b([a-z]{2}\s?\d{1,2}\s?[a-z]{1,3}\s?\d{3,4})\b/);
  const items: MaterialItem[] = [];
  for (const clause of splitClauses(body)) {
    const q = clause.match(
      /(\d+(?:\.\d+)?)\s*(bags?|bori|boriyan|boriya|ton|tons|tonne|mt|kg|quintal|qtl|trolley|trolly|truck|cft|brass|pcs|nos|pieces?|ft|feet|bundles?|coil|ltr)?\b/,
    );
    if (!q) continue;
    const material = clause
      .replace(q[0], ' ')
      .replace(
        /\b(aaya|aya|aatya|aayi|aai|aa|gaya|gayi|received|delivered|aaye|hai|se|say|from|challan|site|par|pe|me|mein|aaj|leke|lekar|le|ke|kar|ko|liya|laya|layi|lekr)\b/g,
        ' ',
      )
      .replace(/[^a-z\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!material) continue;
    items.push({ material: titleCase(material), qty: parseFloat(q[1]), unit: q[2] ?? null });
  }
  if (!items.length) return null;
  return { dealerName, items, challanNumber: challan?.[1]?.toUpperCase() ?? null, vehicleNumber: vehicle?.[1]?.toUpperCase().replace(/\s/g, '') ?? null };
}

function parseProgress(t: string): Interpretation['progress'] {
  const mistri = t.match(/(\d+)\s*(?:mistri|mistry|mason|karigar|raj ?mistri)/);
  const beldar = t.match(/(\d+)\s*(?:beldar|beldaar|helper|mazdoor|majdoor|labour|labor)/);
  const other = t.match(/(\d+)\s*(?:carpenter|painter|plumber|electrician|welder|other)/);
  const work = splitClauses(
    t
      .replace(
        /(\d+)\s*(?:mistri|mistry|mason|karigar|raj ?mistri|beldar|beldaar|helper|mazdoor|majdoor|labour|labor|carpenter|painter|plumber|electrician|welder)/g,
        ' ',
      )
      .replace(/\btotal\b|\blabour count\b|\baaj\b|\baaj ka kaam\b/g, ' '),
  )
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s.length > 3)
    .map((s) => s[0].toUpperCase() + s.slice(1));
  return {
    work,
    mistriCount: mistri ? +mistri[1] : null,
    beldarCount: beldar ? +beldar[1] : null,
    otherLabourCount: other ? +other[1] : null,
  };
}

function parseUpi(raw: string, t: string): Interpretation['upi'] {
  const utr = t.match(/\b(\d{12})\b/)?.[1] ?? t.match(/(?:utr|ref(?:erence)?|txn)\s*(?:no\.?|id|:)?\s*([a-z0-9]{10,22})/)?.[1] ?? null;
  const upiId = raw.match(/\b([a-zA-Z0-9.\-_]{2,})@([a-zA-Z]{2,})\b/)?.[0]?.toLowerCase() ?? null;
  const app = t.match(/\b(gpay|google pay|phonepe|phone pe|paytm|bhim|cred|amazon pay)\b/)?.[1] ?? null;
  const withoutUtr = utr ? t.replace(utr, ' ') : t;
  const amt = amountsIn(withoutUtr.replace(/[a-z0-9.\-_]+@[a-z]+/g, ' '));
  const payee =
    raw.match(/(?:paid to|sent to|to)\s+([A-Za-z][A-Za-z .]{1,40}?)(?=\s+(?:upi|utr|rs|₹|via|on|ref|\d)|\s*[,(]|\s+[a-zA-Z0-9.\-_]+@|$)/i)?.[1] ??
    raw.match(/([A-Za-z][A-Za-z .]{1,40}?)\s+ko\s+(?:rs|₹|\d)/i)?.[1] ??
    null;
  if (!amt.length) return null;
  return { amount: amt[0], payeeName: payee ? titleCase(payee.trim()) : null, upiId, utr, app, paidAt: null };
}

const NOT_A_NAME = new Set(
  'ab tak tk abhi aaj kal total kul is iss pichle pichhle last this mahine mahina month hafte hafta week ne maine humne hamne log sab sabko kis kisko kisne usko unko isko mujhe hume kitna kitne kitni how much paid sent to the mein me main par pe site engineer engineers supervisor supervisors sab'.split(
    ' ',
  ),
);

const MATERIAL_WORDS: [string, RegExp][] = [
  ['Sariya', /\b(sariya|saria|sarya|steel|tmt)\b/],
  ['Cement', /\b(cement|bori)\b/],
  ['Ret', /\b(ret|reti|badarpur|sand)\b/],
  ['Rodi', /\b(rodi|gitti|aggregate)\b/],
  ['Eent', /\b(eent|int|inte|brick|bricks)\b/],
  ['Tiles', /\b(tile|tiles|marble)\b/],
];

/** "rakesh se ab tak kitna maal liya?" / "is mahine kitna cement aaya" → { name, material, period }. */
function parseMaterialQuery(t: string): Interpretation['query'] {
  const asks = /\b(kitna|kitne|kitni|kya kya|how much|total|kul)\b/.test(t) || /\?/.test(t);
  const material = MATERIAL_WORDS.find(([, re]) => re.test(t))?.[0] ?? null;
  const goods = material || /\b(maal|mal|saman|samaan|material|goods)\b/.test(t);
  const came =
    /\b(aaya|aaye|aayi|aya|aye|liya|liye|li|le chuke|le chuka|le liya|mangaya|mangwaya|mila|mile|received|delivery|deliver|laga|lagi|lage|lag gaya|lag gayi|lagaya|use|used|khapat|kharch)\b/.test(
      t,
    );
  if (!asks || !goods || !came) return null;
  const dealerRaw = t.match(/([a-z][a-z .&]{1,40}?)\s+se\b/)?.[1];
  const words = (dealerRaw ?? '')
    .split(/\s+/)
    .filter((w) => w && !NOT_A_NAME.has(w) && !MATERIAL_WORDS.some(([, re]) => re.test(w)) && !/^(maal|mal|saman|samaan|material)$/.test(w));
  return { name: words.length ? titleCase(words.slice(-3).join(' ')) : null, material, period: periodOf(t) };
}

const WANT_RE =
  /\b(chahiye|chaiye|chahie|chaahiye|mangwana|mangana|mangwa do|mangwao|mangwa lo|bhejo|bhej do|bhijwa do|bhijwao|order karo|order kar do|order dena|khatam|hai|ho gaya|ho gayi|kal tak|jaldi|urgent)\b/g;

/** "50 bori cement chahiye Rakesh Traders se" / "ret khatam, 3 trolley bhejo" → items + dealer. */
function parseIndent(t: string, dealers: string[]): Interpretation['material'] {
  let dealerName: string | null = fuzzyPick(t, dealers, (d) => [d]) ?? null;
  if (dealerName && !new RegExp(`\\b${dealerName.split(' ')[0].toLowerCase()}`, 'i').test(t)) dealerName = null;
  let body = t;
  // Dealer: the last few words before "se" that are not quantity, unit, material or a want-verb.
  const seAt = t.search(/\s+se\b/);
  if (seAt > 0) {
    const stop =
      /^(\d.*|bori|bags?|ton|tons|kg|trolley|trolly|truck|cft|brass|pcs|nos|chahiye|chaiye|chahie|mangwana|mangana|bhejo|hai|tak|kal|aaj|jaldi|urgent|order|khatam|do|karo|ka|ki|ke)$/;
    const words = t.slice(0, seAt).trim().split(/\s+/);
    const picked: string[] = [];
    for (let k = words.length - 1; k >= 0 && picked.length < 3; k--) {
      const w = words[k];
      if (stop.test(w) || MATERIAL_WORDS.some(([, re]) => re.test(w))) break;
      picked.unshift(w);
    }
    const name = picked.join(' ');
    if (!dealerName && name) dealerName = titleCase(name);
    body = name ? t.replace(new RegExp(`${name.replace(/[^a-z0-9 ]/g, '.')}\\s+se\\b`), ' ') : t.replace(/\bse\b/, ' ');
  }
  if (dealerName) body = body.replace(new RegExp(dealerName.toLowerCase().replace(/[^a-z0-9 ]/g, '.'), 'g'), ' ');
  const parsed = parseMaterial(body.replace(WANT_RE, ' '), []);
  const anyMaterial = MATERIAL_WORDS.find(([, re]) => re.test(t))?.[0];
  if (!parsed) return anyMaterial ? { dealerName, items: [{ material: anyMaterial, qty: null, unit: null }] } : null;
  parsed.items = parsed.items.map((i) =>
    MATERIAL_WORDS.some(([, re]) => re.test(i.material.toLowerCase())) || !anyMaterial ? i : { ...i, material: anyMaterial },
  );
  return { ...parsed, dealerName };
}

/** Khata, hafta, workers, haazri, RA bill, dashboard: short commands checked before money questions. */
function phaseBIntent(q: string, raw: string, ctx: AiContext): Partial<Interpretation> | null {
  if (/^\s*(dashboard|website|web link|login link|dashboard link|portal|web dashboard)\b/.test(q)) return { intent: 'DASHBOARD' };
  if (/\b(client bill|ra bill|r\.a\. bill|running bill|client ka bill|bill bana|bill banao|bill bana de|bill bana do)\b/.test(q)) return { intent: 'RA_BILL' };

  // Dealer khata: a known dealer + hisaab/khata/baaki.
  const dealer = ctx.dealers.find((d) => {
    const w = d.toLowerCase().split(' ')[0];
    return w.length >= 3 && new RegExp(`\\b${w.replace(/[^a-z0-9]/g, '.')}\\b`).test(q);
  });
  if (dealer && /\b(khata|khaata|hisaab|hisab|baaki|baki|balance|due|statement|udhaar|udhar)\b/.test(q) && !/\b(maal|saman|samaan)\b/.test(q)) {
    return { intent: 'DEALER_KHATA', query: { name: dealer, period: 'ALL' } };
  }
  const khata = q.match(/^\s*([a-z][a-z .&]{1,40}?)\s+(?:ka\s+)?(?:khata|khaata)\b/);
  if (khata) return { intent: 'DEALER_KHATA', query: { name: titleCase(khata[1]), period: 'ALL' } };

  // "Raju mistri 900 roz" → worker with a daily rate.
  const wk = q.match(
    /^\s*(?:add\s+(?:worker|labour)\s+)?([a-z]+(?: [a-z]+)?)\s+(mistri|mistry|beldar|beldaar|helper|labour|majdoor|mazdoor|carpenter|painter|welder|karigar)\s+(\d{3,5})\s*(?:rs|rupaye|rupay|₹)?\s*(?:roz|rozana|per day|\/day|daily|dihadi|dihaadi|din|pratidin)\b/,
  );
  if (wk) return { intent: 'ADD_WORKER', worker: { name: titleCase(wk[1]), kind: titleCase(wk[2]), dailyRate: +wk[3] } };

  // "Raju mistri hafta" / "Shyam ka hafta kitna bana" (not "Ramu ko 2000 diye hafta").
  if (/\b(hafta|hafte|weekly)\b/.test(q) && !/\d/.test(q) && !/\b(diya|diye|de diya|bheja|bheje)\b/.test(q)) {
    const name = q
      .replace(/\b(pichle|pichhle|last|is|iss|this)\s+(hafte|hafta|week)\b/g, ' ')
      .replace(
        /\b(hafta|hafte|weekly|ka|ki|ke|kitna|kitne|bana|banta|hai|hisaab|hisab|batao|btao|bata|do|mistri|mistry|beldar|helper|labour|ko|wage|payment|\?)\b/g,
        ' ',
      )
      .replace(/[^a-z ]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    // "hafta sheet" / "sabka hafta" / "Jhatikara hafta": the whole site's sheet (name null).
    const rest = name
      .replace(/\b(sheet|sab|sabka|sabki|sabhi|saare|sare|list|site|all|puri|poori|nikalo|dikhao|bhejo|show)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const letters = (x: string) =>
      x
        .toLowerCase()
        .replace(/[^a-z ]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const site = rest ? (ctx.sites ?? []).find((s) => letters(s) === rest) : undefined;
    if (/\b(hafta|weekly|sheet)\b/.test(q) && (!rest || site))
      return { intent: 'HAFTA', ...(site ? { siteName: site } : {}), query: { name: null, period: periodOf(q) === 'LAST_WEEK' ? 'LAST_WEEK' : 'WEEK' } };
    // "pichle hafte kitna kharcha hua" is a spend question: "Kharcha Hua" is not a worker.
    if (name && name.split(' ').length <= 3 && !/\b(kharcha|kharche|kharch|kharchaa|spend|spent|expenses?)\b/.test(name))
      return { intent: 'HAFTA', query: { name: titleCase(name), period: periodOf(q) === 'ALL' ? 'WEEK' : periodOf(q) } };
  }

  // Haazri as text: "haazri: Raju, Shyam" / "aaj 8 log aaye" / "sab aaye".
  if (
    /\b(haazri|hazri|haziri|hajri|attendance)\b/.test(q) ||
    /^\s*sab aaye\s*$/.test(q) ||
    /^\s*aaj\s+\d+\s+(log|labour|mazdoor|majdoor|aadmi|bande)\s+(aaye|aye|hai|hain)\s*$/.test(q)
  ) {
    return { intent: 'ATTENDANCE', attendance: parseAttendance(q) };
  }
  return null;
}

function parseAttendance(t: string): Interpretation['attendance'] {
  const headCount = Number(t.match(/(\d+)\s*(log|labour|mazdoor|majdoor|aadmi|bande|people|workers)/)?.[1]) || null;
  const all = /\bsab\s+(aaye|aye|aa gaye|present)\b/.test(t);
  const list = t.split(/haazri|hazri|haziri|hajri|attendance/)[1] ?? '';
  const names = list
    .replace(/\b(aaj|ki|ka|ke|me|mein|aaye|aye|present|hai|hain|aur|and|log|\d+)\b/g, ',')
    .split(/[,:;/&]+/)
    .map((x) => x.replace(/[^a-z ]/g, '').trim())
    .filter((x) => x && x.length >= 3 && x.split(' ').length <= 2)
    .map(titleCase);
  return { headCount, names: names.length ? names : null, all: all || null };
}

const BUDGET_WORD = /\b(budget|bajat|bujet|budjet)\b/;

/** "Jhatikara ka budget 50 lakh", "cement budget 8 lakh", "material budget hatao", "budget kitna bacha". */
function budgetIntent(q: string): Partial<Interpretation> | null {
  if (!BUDGET_WORD.test(q)) return null;
  const rest = q.replace(new RegExp(BUDGET_WORD.source, 'g'), ' ');
  const cat = categoryOf(rest);
  const category = /\b(total|overall|pura|poora|poore|puri)\b/.test(rest) || cat === 'OTHER' || cat === 'PERSONAL' ? null : cat;
  if (/\b(hatao|hata do|hata|remove|delete|cancel|clear)\b/.test(q)) return { intent: 'BUDGET_SET', budget: { amount: null, category, remove: true } };
  const asks = /\b(kitna|kitne|kitni|kya|status|bacha|bachi|baki|baaki|left|dikhao|batao|btao|bata|show|kaisa|kaha)\b|\?/.test(q);
  const amounts = [...q.matchAll(/\b(\d+(?:\.\d+)?)\b/g)].map((m) => Number(m[1])).filter((n) => n >= 1000);
  if (amounts.length && !asks) return { intent: 'BUDGET_SET', budget: { amount: Math.max(...amounts), category, remove: false } };
  return { intent: 'BUDGET_STATUS' };
}

/** Subcontractor messages: payout request, else a work update / measurement. */
function tradeIntent(t: string): Partial<Interpretation> {
  if (/\b(mera|meri|mere)\s+(hisaab|hisab|khata|payment)\b|^\s*(hisaab|hisab|khata|balance)\s*\??\s*$/.test(t)) return { intent: 'BALANCE' };
  const amt = amountsIn(t)[0];
  if (amt && /\b(payment|paisa|paise|paisaa|bill|chahiye|chaiye|de do|dedo|advance|bhejo|bhej do|pay)\b/.test(t)) {
    return {
      intent: 'PAYOUT_REQUEST',
      trade: {
        amount: amt,
        work:
          t
            .replace(/\d[\d,]*/g, ' ')
            .replace(/\s+/g, ' ')
            .trim() || null,
      },
    };
  }
  const m = t.match(/(\d+(?:\.\d+)?)\s*(sqft|sq ft|sft|rft|running feet|feet|ft|point|points|nos|no|pcs|meter|mtr|m2|sqm|bathroom|room|floor)\b/);
  return { intent: 'TRADE_UPDATE', trade: { work: t.trim() || null, qty: m ? +m[1] : null, unit: m ? m[2] : null } };
}

/** "ab tak Ramu ko kitne bheje?" / "how much paid to Ramu this month" → { name, period }. */
function parsePayeeQuery(t: string): Interpretation['query'] {
  const asks = /\b(kitna|kitne|kitni|kitnaa|how much|total|kul)\b/.test(t) || /\b(ka|ki|ke) (hisaab|hisab|total)\b/.test(t);
  const paidVerb =
    /\b(diya|diye|di|dia|de|chuka|chuke|chuki|bheja|bheje|bheji|bhej|bheje|paid|pay|payment|gaya|gaye|gya|gye|gyi|sent|mila|mile|hisaab|hisab|total)\b/.test(t);
  if (!asks || !paidVerb) return null;
  // "kis kis ko kitna diya" / "sabko kitna diya": everyone, payee by payee.
  if (/\b(kis kis|kis-kis|kisko|kisku|kis ko|sabko|sab ko|sabka|who all|everyone|payee wise|naam wise)\b/.test(t)) return { name: null, period: periodOf(t) };
  const clean = (raw?: string) => {
    const words = (raw ?? '')
      .replace(/[^a-z .&]/g, ' ')
      .split(/\s+/)
      .filter((w) => w && !NOT_A_NAME.has(w));
    return words.length ? titleCase(words.slice(-3).join(' ')) : null;
  };
  const name =
    clean(t.match(/([a-z][a-z .&]{1,40}?)\s+(?:ko|ku)\b/)?.[1]) ??
    clean(t.match(/\b(?:paid to|sent to|given to|to)\s+([a-z][a-z .&]{1,40}?)(?=\s+(?:so far|till|this|last|in|today|yesterday|ab)|\s*[?.!]|\s*$)/)?.[1]) ??
    clean(t.match(/([a-z][a-z .&]{1,40}?)\s+(?:ka|ki|ke)\s+(?:hisaab|hisab|total)\b/)?.[1]);
  if (!name) return null;
  return { name, period: periodOf(t) };
}

function periodOf(t: string): QueryPeriod {
  if (/\b(aaj|today)\b/.test(t)) return 'TODAY';
  if (/\b(kal|yesterday)\b/.test(t)) return 'YESTERDAY';
  if (/\b(pichle|pichhle|last) (mahine|month)\b/.test(t)) return 'LAST_MONTH';
  if (/\b(pichle|pichhle|last) (hafte|hafta|week)\b/.test(t)) return 'LAST_WEEK';
  if (/\b(is|iss|this) (mahine|month)\b|\bmonth\b/.test(t)) return 'MONTH';
  if (/\b(is|iss|this) (hafte|week)\b|\bweek\b/.test(t)) return 'WEEK';
  return 'ALL';
}

/** "Ramu ko 2000 diye" → "Ramu": who the money went to, when a name precedes "ko". */
/** "Raj 8737836035" / "add Raj 87378 36035": just a name and a phone number. */
export function bareContact(raw: string): { name: string; phone: string } | null {
  const m = raw.match(/^\s*(?:add\s+)?([A-Za-z][A-Za-z .]{1,40}?)\s+(\+?[\d\s-]{10,15})\s*$/i);
  const phone = m?.[2].replace(/\D/g, '') ?? '';
  return m && phone.length >= 10 ? { name: titleCase(m[1].trim()), phone } : null;
}

export function paidToOf(t: string): string | null {
  const m = t.match(/^\s*([a-z][a-z.]*(?: [a-z][a-z.]*)?) (?:ko|ku) (?:rs\s*)?\d/);
  if (!m) return null;
  const filler = new RegExp(FILLER.source);
  const words = m[1].split(' ').filter((w) => !NOT_A_NAME.has(w) && !filler.test(` ${w} `));
  if (!words.length || CATEGORY_WORDS.some(([, re]) => re.test(words.join(' ')))) return null;
  return titleCase(words.join(' '));
}

function imageKindFromCaption(t: string): ImageKind | null {
  if (/\b(upi|utr|gpay|google pay|phonepe|paytm|bhim|paid to|screenshot|payment)\b/.test(t) || /[a-z0-9.\-_]+@[a-z]{2,}/.test(t)) return 'UPI_SCREENSHOT';
  if (/\b(challan|bilty|aaya|aayi|aai|delivered|received|truck)\b/.test(t)) return 'CHALLAN';
  if (/\b(parchi|bill|receipt|rasid|raseed)\b/.test(t)) return 'PARCHI';
  if (/\b(photo|progress|kaam|work|site photo)\b/.test(t)) return 'SITE_PHOTO';
  return null;
}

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
    const siteName = ctx.sites.find((s) => new RegExp(`\\b${s.toLowerCase().replace(/[^a-z0-9 ]/g, '.')}\\b`).test(t)) ?? null;
    const imageKind = hasImage ? imageKindFromCaption(t) : null;
    const out = (o: Partial<Interpretation>): Interpretation => ({ ...base, siteName, imageKind, ocrConfidence: hasImage ? 0.9 : null, confidence: 0.8, ...o });

    // A trade subcontractor's chat: work updates, measurements, payout requests.
    if (ctx.role === 'TRADE') return out(tradeIntent(t));

    // Payment questions first: "report btao kisko kitna diya" is a payee breakdown, not the summary.
    if (!hasImage) {
      // The site name is a scope, not part of a person's or dealer's name.
      const q = siteName ? t.replace(new RegExp(`\\b${siteName.toLowerCase().replace(/[^a-z0-9 ]/g, '.')}\\b`), ' ').replace(/\s+/g, ' ') : t;
      const budget = budgetIntent(q);
      if (budget) return out(budget);
      const special = phaseBIntent(q, raw, ctx);
      if (special) return out(special);
      // "Raju ke paas kitna cash bacha hai (aur aaj total kharcha)?"
      const holder = q.match(/\b([a-z]+(?: [a-z]+)?)\s+(?:ke paas|ke pass|ke pas|pe|par)\s+(?:abhi\s+)?(?:kitna|kitne|kitni)\b/);
      if (holder && /\b(cash|paisa|paise|imprest|bacha|bache|bachi|baaki|baki|left)\b/.test(q)) {
        const name = holder[1]
          .split(' ')
          .filter((w) => !NOT_A_NAME.has(w))
          .join(' ');
        return out({ intent: 'BALANCE', query: { name: name ? titleCase(name) : null, period: 'ALL' } });
      }
      if (/\b(engineers?|supervisors?|sab|kis kis|kiske)\b.*\b(paas|pass)\b.*\b(cash|paisa|bacha)\b/.test(q)) return out({ intent: 'BALANCE' });
      const matQuery = parseMaterialQuery(q);
      if (matQuery) return out({ intent: 'MATERIAL_TOTAL', query: matQuery });
      const query = parsePayeeQuery(q);
      if (query) return out({ intent: 'PAYEE_TOTAL', query });
      // "kitna kharcha hua is mahine" / "aaj ka kharcha": a spend question (no amount in it), never
      // a work note or an expense. Today → the day's report; a period or "total / ab tak" → spend by payee.
      const spendWord = /\b(kharcha|kharche|kharch|kharchaa|spend|spent|expenses?)\b/;
      const asking = /\b(kitna|kitne|kitni|kitnaa|kul|total|how much)\b/.test(q) || /\b(ka|ki|ke) (kharcha|kharche|kharch)\b/.test(q) || /\?\s*$/.test(raw);
      if (!/\d/.test(q) && spendWord.test(q) && asking) {
        const period = periodOf(q);
        const wide = period !== 'TODAY' && (period !== 'ALL' || /\b(total|kul|ab tak|abhi tak|till now|so far)\b/.test(q));
        return out(wide ? { intent: 'PAYEE_TOTAL', query: { name: null, period } } : { intent: 'REPORT' });
      }
    }

    // ── Commands (exact-ish) ──
    if (/^\s*(undo|cancel last|delete last|galat entry|last entry hatao|hatao)\s*$/.test(t)) return out({ intent: 'UNDO' });
    if (/^\s*(report|hisaab|hisab|hisaab do|summary|aaj ka hisaab|daily report)\b/.test(t)) return out({ intent: 'REPORT' });
    if (/^\s*(balance|bal|kitna bacha|bacha|cash balance|imprest)\s*\??\s*$/.test(t)) return out({ intent: 'BALANCE' });
    if (/^\s*(sites?|meri sites|site list)\s*$/.test(t)) return out({ intent: 'LIST_SITES' });
    if (/^\s*(pending|untagged|tag|pending tag)\s*$/.test(t)) return out({ intent: 'PENDING_TAGS' });
    if (/^\s*(help|madad|menu|\?|hi|hello|hey|namaste|namaskar|start)\s*!?\s*$/.test(t)) return out({ intent: 'HELP' });

    const corr = t.match(/(\d+(?:\.\d+)?)\s*(?:nahi|nhi|nahin|not|no)\s*,?\s*(\d+(?:\.\d+)?)\s*(?:tha|thi|the|hai|was|hona chahiye|kar do|kardo)?/);
    if (corr) return out({ intent: 'CORRECTION', correction: { oldAmount: +corr[1], newAmount: +corr[2] } });
    const corr2 = t.match(/(?:galti|galat|wrong|sahi)\b.*?(\d+(?:\.\d+)?)\s*(?:tha|thi|hai|was)/);
    if (corr2) return out({ intent: 'CORRECTION', correction: { newAmount: +corr2[1] } });

    const sw = t.match(/^\s*(?:switch site|site switch|site badlo|site change|change site)\s*(.*)$/);
    if (sw) return out({ intent: 'SWITCH_SITE', siteName: sw[1]?.trim() || siteName });

    const addSite = raw.match(/^\s*(?:add site|new site|naya site|nayi site|site add)\s+(.+)$/i);
    if (addSite) return out({ intent: 'ADD_SITE', newSiteName: addSite[1].trim() });

    const addSup = raw.match(/^\s*add\s+(?:supervisor|engineer|site engineer|munshi|manager)\s+(.+?)\s+(\+?[\d\s-]{10,15})\s*(.*)$/i);
    if (addSup)
      return out({
        intent: 'ADD_SUPERVISOR',
        person: { name: addSup[1].trim(), phone: addSup[2].replace(/\D/g, '') },
        siteName: addSup[3]?.trim() || siteName,
      });

    const addDealer = raw.match(/^\s*add\s+(?:dealer|supplier|vendor)\s+(.+?)\s+(\+?[\d\s-]{10,15})\s*$/i);
    if (addDealer) return out({ intent: 'ADD_DEALER', person: { name: addDealer[1].trim(), phone: addDealer[2].replace(/\D/g, '') } });
    // Just a name and a number ("Raj 8737836035"): a new contact of unknown kind; the router asks which.
    const bare = bareContact(raw);
    if (bare) return out({ intent: 'ADD_DEALER', person: bare });

    // ── UPI screenshot caption / UPI text ──
    if (imageKind === 'UPI_SCREENSHOT' || /\b(upi|utr|gpay|phonepe|paytm)\b/.test(t)) {
      const upi = parseUpi(raw, t);
      if (upi) return out({ intent: 'UPI_PAYMENT', imageKind: hasImage ? 'UPI_SCREENSHOT' : null, upi });
    }

    // ── Imprest: owner gives cash to an engineer ──
    if (ctx.role === 'OWNER' && /\b(gave|given|give|diya|diye|de diya|dediya|de diye|bheja|bheje|transfer|imprest|advance)\b/.test(t)) {
      const person = fuzzyPick(t, ctx.engineers, (e) => [e]);
      const hit = person && t.includes(person.toLowerCase().split(' ')[0]);
      const amt = amountsIn(t);
      if (hit && amt.length) return out({ intent: 'IMPREST_CREDIT', imprest: { personName: person, amount: amt[0] } });
    }

    // ── Haazri caption on a labour photo ──
    if (hasImage && /\b(haazri|hazri|haziri|hajri|attendance|labour photo)\b/.test(t))
      return out({ intent: 'ATTENDANCE', imageKind: 'SITE_PHOTO', attendance: parseAttendance(t) });

    // ── Inter-site transfer: "40 bori cement Jhatikara se Sector 57 bheja" ──
    const sitesIn = [...ctx.sites, ...(ctx.otherSites ?? [])].filter((s) => new RegExp(`\\b${s.toLowerCase().replace(/[^a-z0-9 ]/g, '.')}\\b`).test(t));
    if (sitesIn.length >= 2 && /\b(bheja|bheji|bheje|bhej diya|bhej diye|bhijwaya|shift|shifted|transfer|le gaye|le gaya|gaya|gayi)\b/.test(t)) {
      const order = sitesIn.sort((a, b) => t.indexOf(a.toLowerCase()) - t.indexOf(b.toLowerCase()));
      const fromSe = t.match(new RegExp(`(${sitesIn.map((x) => x.toLowerCase().replace(/[^a-z0-9 ]/g, '.')).join('|')})\\s+se\\b`))?.[1];
      const from = sitesIn.find((x) => x.toLowerCase() === fromSe) ?? order[0];
      const to = sitesIn.find((x) => x !== from)!;
      let rest = t;
      for (const x of sitesIn) rest = rest.replace(new RegExp(`\\b${x.toLowerCase().replace(/[^a-z0-9 ]/g, '.')}\\b`, 'g'), ' ');
      const material = parseMaterial(rest.replace(/\b(se|ko|bheja|bheji|bheje|bhej diya|shift|transfer)\b/g, ' '), []);
      if (material) return out({ intent: 'TRANSFER', siteName: from, material: { ...material, dealerName: null }, transfer: { fromSite: from, toSite: to } });
    }

    // ── Rentals: "120 shuttering plate kiraye pe aayi 5 rupaye roz" / "plate wapas kar di" ──
    const rentItem = /\b(shuttering|plate|plates|prop|props|jack|jacks|mixer|machine|scaffold|scaffolding|ballie|balli|vibrator|lift|crane|jcb)\b/;
    if (rentItem.test(t) && /\b(wapas|vapas|return|returned|lauta|lautaya|lauta di|wapis)\b/.test(t)) {
      return out({ intent: 'RENTAL_RETURN', rental: { item: titleCase(t.match(rentItem)![1]) } });
    }
    if (rentItem.test(t) && /\b(kiraye|kiraya|kiraaye|rent|hire|bhade|bhaade|bhada)\b/.test(t)) {
      const qty = t.match(/(\d+)\s*(?:pcs|piece|nos|no|shuttering|plate|plates|prop|props|jack|jacks|mixer|machine)/)?.[1];
      const rate = t.match(/(\d+(?:\.\d+)?)\s*(?:rs|rupaye|rupay|₹)?\s*(?:roz|rozana|per day|\/day|din|daily|pratidin)/)?.[1];
      // Vendor: the words just before the last "se", after the rate ("… 5 rupaye roz Sharma Shuttering se").
      const vendorRaw = t.match(/(?:roz|rozana|per day|din|daily|aayi|aaya|aaye|liya|li|pe|par)\s+([a-z][a-z ]{1,30}?)\s+se\b/)?.[1];
      const vendor = vendorRaw
        ?.split(' ')
        .filter((w) => w && !/^(kiraye|kiraya|pe|par|aayi|aaya|aaye|roz|rupaye|rs)$/.test(w))
        .join(' ');
      const item = /\b(plate|plates)\b/.test(t) ? 'Shuttering plate' : titleCase(t.match(rentItem)![1]);
      return out({
        intent: 'RENTAL_START',
        rental: { item, qty: qty ? +qty : 1, unit: 'pcs', ratePerDay: rate ? +rate : null, vendor: vendor ? titleCase(vendor) : null },
      });
    }

    // ── Indent: material requested, not arrived ──
    const wantVerb =
      /\b(chahiye|chaiye|chahie|chaahiye|mangwana|mangana|mangwa do|mangwao|mangwa lo|bhejo|bhej do|bhijwa do|bhijwao|order karo|order kar do|order dena|khatam)\b/.test(
        t,
      );
    const matWord = CATEGORY_WORDS.find(([c]) => c === 'MATERIAL')![1].test(t);
    if (wantVerb && matWord && !/\b(kitna|kitne|kya)\b/.test(t)) {
      const material = parseIndent(siteName ? t.replace(new RegExp(`\\b${siteName.toLowerCase().replace(/[^a-z0-9 ]/g, '.')}\\b`), ' ') : t, ctx.dealers);
      if (material) return out({ intent: 'INDENT', material });
    }

    // ── Material receipt ──
    const deliveryVerb =
      /\b(aaya|aya|aatya|aaye|aayi|aai|aa gaya|aa gayi|aagya|aagyi|leke|le aaya|le aaye|lekar|mangaya|mangwaya|received|delivered|delivery|unload|utra|utri|gaadi aayi)\b/.test(
        t,
      );
    const hasMaterialWord = CATEGORY_WORDS.find(([c]) => c === 'MATERIAL')![1].test(t);
    // Word-bounded: "Rakesh Traders" ends in "rs" but is not rupees.
    const hasMoney = amountsIn(t).length > 0 && /\b(rs|rupaye|rupay|rupees|ka|ki|ke)(?=\b|\d)|\/-|₹/.test(t);
    // "200 bags cement from Rakesh Traders challan 4471": a challan number is not an amount.
    const challanLine = /\b(challan|bilty)\b/.test(t) && new RegExp(QTY_RE.source).test(t);
    if (((deliveryVerb || challanLine) && hasMaterialWord && !hasMoney) || imageKind === 'CHALLAN') {
      // The site name isn't part of the material ("2 trolley ret aa gayi Jhatikara").
      const material = parseMaterial(siteName ? t.replace(new RegExp(`\\b${siteName.toLowerCase().replace(/[^a-z0-9 ]/g, '.')}\\b`), ' ') : t, ctx.dealers);
      if (material) return out({ intent: 'MATERIAL_RECEIPT', imageKind: hasImage ? 'CHALLAN' : null, material });
    }

    // ── Progress / labour count ──
    const progressWords =
      /\b(kaam|work|complete|completed|ho gaya|ho gayi|hua|plaster|slab|shuttering|brickwork|brick work|chinai|casting|sqft|sq ft|rft|progress|khudai|excavation|pcc|rcc|column|beam|flooring|tiling|labour count)\b/.test(
        t,
      );
    const headcount = /(\d+)\s*(mistri|mistry|mason|beldar|beldaar|helper|mazdoor|majdoor|karigar)/.test(t);
    if ((progressWords || (headcount && !hasMoney)) && !hasMoney) {
      return out({ intent: 'PROGRESS_UPDATE', imageKind: hasImage ? 'SITE_PHOTO' : null, progress: parseProgress(t) });
    }

    // ── Expense ──
    const expense = parseExpense(t);
    if (expense) expense.paidTo = paidToOf(t);
    if (expense) return out({ intent: 'EXPENSE', imageKind: hasImage ? (imageKind ?? 'PARCHI') : null, expense });

    if (hasImage && imageKind === 'SITE_PHOTO') return out({ intent: 'PROGRESS_UPDATE', progress: { work: [] } });
    return out({ intent: 'UNKNOWN', confidence: 0.2 });
  }
}
