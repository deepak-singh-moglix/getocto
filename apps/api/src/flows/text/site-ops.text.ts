import { catalogue } from '../../common/i18n';

/* Material moved between sites, and equipment on hire. */
export const SITE_OPS = catalogue({
  hinglish: {
    askWhat: 'Kya bheja? Jaise: "40 bori cement Jhatikara se Sector 57 bheja"',
    whichSites: (all: string, a: string, b: string) => `Kis site se kis site? Sites: ${all}\nJaise: "40 bori cement ${a} se ${b} bheja"`,
    transferSent: (items: string, from: string, to: string) => `🚚 *Transfer:* ${items} · ${from} → ${to}\n⏳ ${to} se "Received" ka intezaar.`,
    incoming: (from: string, items: string, to: string, by: string) =>
      `🚚 *${from} se maal aa raha hai*\n${items} → ${to}\nBheja: ${by}. Pahunchne par batayein:`,
    receivedBtn: '✅ Received',
    shortBtn: '⚠️ Kam aaya',
    noSupervisor: (to: string) => `ℹ️ ${to} par koi supervisor nahi hai — pahunchne par khud "Received" dabayein.`,
    notFound: 'Transfer nahi mila.',
    alreadyReceived: 'Ye transfer pehle hi receive ho chuka hai.',
    shortStatus: (items: string, from: string, to: string, by: string, note: string) => `⚠️ *Transfer mein kami:* ${items} (${from} → ${to})\n${by}: "${note}"`,
    receivedStatus: (items: string, from: string, to: string, by: string) => `✅ *Received:* ${items} · ${from} → ${to} (${by})`,
    noteSent: (note: string) => `📝 Note bhej diya: "${note}"`,
    receivedReply: (items: string, to: string) => `✅ ${items} ${to} par receive ho gaya.`,
    askShort: `Kitna aaya / kya kam hai? Likh ke bhejein (jaise "sirf 35 bori aaye").`,
    askRental: 'Kya kiraye pe aaya? Jaise: "120 shuttering plate kiraye pe aayi 5 rupaye roz Sharma Shuttering se"',
    rentStarted: (what: string, site: string) => `⏱️ *Rent clock shuru:* ${what} · ${site}\n`,
    perDay: (rate: string, qty: number, total: string) => `${rate}/din × ${qty} = *${total}/din*`,
    noRate: '⚠️ Rate nahi mila — "5 rupaye roz" jaisa bhejein, tab tak ₹0 gin rahe hain.',
    rentReminder: (item: string) => `\nHar hafte yaad dilayenge. Wapas karne par likhein: "${item} wapas kar di".`,
    whichReturn: (list: string) => `Kaunsa saman wapas hua? Kiraye pe: ${list}`,
    noneOnRent: 'Koi saman kiraye pe nahi chal raha.',
    returned: (what: string, site: string, days: number, qty: number, rate: string, total: string, vendor: string) =>
      `✅ *Return:* ${what} · ${site}\n${days} din × ${qty} × ${rate} = *${total}* kiraya bana${vendor}.`,
    nudge: (what: string, days: number, accrued: string, site: string, vendor: string, perDay: string) =>
      `⏱️ *Kiraya chal raha hai:* ${what} = ${days} days, ${accrued} accrued · ${site}${vendor}\nKaam khatam ho to wapas karein — har din ${perDay} lag raha hai.`,
    returnBtn: '✅ Return ho gaya',
  },
  en: {
    askWhat: 'What did you send? E.g.: "Sent 40 bags cement from Jhatikara to Sector 57"',
    whichSites: (all: string, a: string, b: string) => `From which site to which site? Sites: ${all}\nE.g.: "Sent 40 bags cement from ${a} to ${b}"`,
    transferSent: (items: string, from: string, to: string) => `🚚 *Transfer:* ${items} · ${from} → ${to}\n⏳ Waiting for "Received" from ${to}.`,
    incoming: (from: string, items: string, to: string, by: string) =>
      `🚚 *Material coming from ${from}*\n${items} → ${to}\nSent by: ${by}. Let us know when it arrives:`,
    receivedBtn: '✅ Received',
    shortBtn: '⚠️ Short',
    noSupervisor: (to: string) => `ℹ️ ${to} has no supervisor — tap "Received" yourself when it arrives.`,
    notFound: 'Transfer not found.',
    alreadyReceived: 'This transfer has already been received.',
    shortStatus: (items: string, from: string, to: string, by: string, note: string) => `⚠️ *Transfer short:* ${items} (${from} → ${to})\n${by}: "${note}"`,
    receivedStatus: (items: string, from: string, to: string, by: string) => `✅ *Received:* ${items} · ${from} → ${to} (${by})`,
    noteSent: (note: string) => `📝 Note sent: "${note}"`,
    receivedReply: (items: string, to: string) => `✅ ${items} received at ${to}.`,
    askShort: `How much came / what is short? Type it (e.g. "only 35 bags came").`,
    askRental: 'What came on hire? E.g.: "120 shuttering plates on hire at 5 rupees a day from Sharma Shuttering"',
    rentStarted: (what: string, site: string) => `⏱️ *Rent clock started:* ${what} · ${site}\n`,
    perDay: (rate: string, qty: number, total: string) => `${rate}/day × ${qty} = *${total}/day*`,
    noRate: '⚠️ No rate found — send something like "5 rupees a day"; until then I\'m counting ₹0.',
    rentReminder: (item: string) => `\nI'll remind you every week. When you return it, type: "${item} returned".`,
    whichReturn: (list: string) => `Which item was returned? On hire: ${list}`,
    noneOnRent: 'Nothing is on hire right now.',
    returned: (what: string, site: string, days: number, qty: number, rate: string, total: string, vendor: string) =>
      `✅ *Returned:* ${what} · ${site}\n${days} days × ${qty} × ${rate} = *${total}* rent${vendor}.`,
    nudge: (what: string, days: number, accrued: string, site: string, vendor: string, perDay: string) =>
      `⏱️ *Rent running:* ${what} = ${days} days, ${accrued} accrued · ${site}${vendor}\nReturn it when the work is done — it costs ${perDay} every day.`,
    returnBtn: '✅ Returned',
  },
});
