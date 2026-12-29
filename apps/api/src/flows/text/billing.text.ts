import { catalogue } from '../../common/i18n';

const rs = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export const BILLING = catalogue({
  hinglish: {
    status: (headline: string, amount: number, total: number) => `💳 *OCTO subscription*\n${headline}\nPlan: ${rs(amount)}/mahina + GST = ${rs(total)}.`,
    free: (headline: string) => `💳 *OCTO subscription*\n${headline}. Aapke liye OCTO free hai. 🙏`,
    payLink: (url: string) => `\n\nAuto-pay (UPI / card) yahan set karein:\n${url}`,
    cancelled: (till: string | null, url: string) =>
      `🛑 *OCTO auto-pay band ho gaya.* Ab koi charge nahi hoga.\n` +
      (till
        ? `OCTO ${till} tak chalta rahega. Uske baad bot nayi entry nahi lega; data, report aur invoice safe rahenge.`
        : 'Bot ab nayi entry nahi lega; data, report aur invoice safe rahenge.') +
      `\n\nDobara chalu karne ke liye:\n${url}`,
    paid: (amount: string, until: string, invoice: string) =>
      `✅ *OCTO payment mil gaya:* ${amount}${until ? `\nPlan ${until} tak chalu.` : ''}\nInvoice ${invoice} saath mein hai. Dhanyavaad! 🙏`,
    autopayOn: (total: string, on: string, url: string) =>
      `✅ *OCTO auto-pay chalu ho gaya.*\nAgla charge ${total}, ${on} ko. Payment hote hi invoice WhatsApp par aayega.\n\nSubscription dekhein:\n${url}`,
    ownerOnly: '💳 OCTO subscription Malik ke account se chalta hai. Malik se baat karein.',
    stopButton: 'Auto-pay band karein',
    stopAsk: (headline: string) =>
      `🛑 *OCTO auto-pay band karein?*\n${headline}\n\nBand karne par aage koi charge nahi hoga. Jitne din ka payment ho chuka hai, OCTO tab tak chalta rahega.`,
    stopYes: 'Haan, band karo',
    stopNo: 'Nahi, chalu rakho',
    stopKept: '👍 Theek hai, auto-pay chalu hai. Kuch nahi badla.',
    stopNotOn: (headline: string) => `💳 *OCTO subscription*\n${headline}\n\nAuto-pay chalu nahi hai, isliye koi charge nahi hoga.`,
    stopFailed: '⚠️ Auto-pay abhi band nahi ho paya. Thodi der baad dobara try karein, ya dashboard par band karein:',
    notSetUp: '\n\nOnline payment abhi set nahi hua. OCTO team se baat karein.',
    locked: (url: string | null) =>
      `🔒 OCTO subscription ka payment baaki hai, isliye nayi entry abhi nahi le sakta. Report aur hisaab dekh sakte hain.${url ? `\n\nPayment karke turant chalu karein:\n${url}` : ''}`,
    lockedSupervisor: '🔒 OCTO subscription ka payment baaki hai, isliye nayi entry abhi nahi le sakta. Malik ko payment ke liye bolein.',
    reminder: {
      trial_ending: (days: number) =>
        `⏳ Aapka OCTO free trial ${days === 1 ? 'kal' : `${days} din mein`} khatam ho raha hai. Kaam chalta rahe, iske liye auto-pay set karein.`,
      free_ending: (days: number) =>
        `⏳ Aapka free OCTO ${days === 1 ? 'kal' : `${days} din mein`} khatam ho raha hai. Aage chalane ke liye auto-pay set karein.`,
      renew_due: (days: number) =>
        `⏳ Aapka OCTO plan ${days === 1 ? 'kal' : `${days} din mein`} khatam ho raha hai aur auto-pay set nahi hai. Kripya auto-pay set karein.`,
      grace: (days: number) =>
        `⚠️ OCTO subscription ka payment baaki hai. ${days} din mein payment nahi hua to bot nayi entry lena band kar dega (data safe rahega).`,
      locked: () =>
        '🔒 OCTO subscription ka payment nahi hua, isliye bot ab nayi entry nahi le raha. Report aur hisaab chalte rahenge. Payment karte hi sab chalu.',
    },
  },
  en: {
    status: (headline: string, amount: number, total: number) => `💳 *OCTO subscription*\n${headline}\nPlan: ${rs(amount)}/month + GST = ${rs(total)}.`,
    free: (headline: string) => `💳 *OCTO subscription*\n${headline}. OCTO is free for you. 🙏`,
    payLink: (url: string) => `\n\nSet up auto-pay (UPI / card) here:\n${url}`,
    paid: (amount: string, until: string, invoice: string) =>
      `✅ *OCTO payment received:* ${amount}${until ? `\nYour plan runs till ${until}.` : ''}\nInvoice ${invoice} is attached. Thank you! 🙏`,
    cancelled: (till: string | null, url: string) =>
      `🛑 *OCTO auto-pay stopped.* Nothing more will be charged.\n` +
      (till
        ? `OCTO keeps working till ${till}. After that the bot takes no new entries; your data, reports and invoices stay.`
        : 'The bot no longer takes new entries; your data, reports and invoices stay.') +
      `\n\nTo switch it back on:\n${url}`,
    autopayOn: (total: string, on: string, url: string) =>
      `✅ *OCTO auto-pay is on.*\nNext charge ${total} on ${on}. The invoice comes on WhatsApp as soon as it is paid.\n\nSee your subscription:\n${url}`,
    ownerOnly: "💳 The OCTO subscription is on the owner's account. Please ask the owner.",
    stopButton: 'Stop auto-pay',
    stopAsk: (headline: string) => `🛑 *Stop OCTO auto-pay?*\n${headline}\n\nNothing more will be charged. OCTO keeps working for the days already paid.`,
    stopYes: 'Yes, stop it',
    stopNo: 'No, keep it',
    stopKept: '👍 OK, auto-pay stays on. Nothing changed.',
    stopNotOn: (headline: string) => `💳 *OCTO subscription*\n${headline}\n\nAuto-pay is not on, so nothing will be charged.`,
    stopFailed: "⚠️ Couldn't stop auto-pay right now. Please try again in a bit, or stop it on the dashboard:",
    notSetUp: '\n\nOnline payment is not set up yet. Please contact the OCTO team.',
    locked: (url: string | null) =>
      `🔒 The OCTO subscription payment is due, so I can't take new entries right now. Reports and balances still work.${url ? `\n\nPay to switch everything back on:\n${url}` : ''}`,
    lockedSupervisor: "🔒 The OCTO subscription payment is due, so I can't take new entries right now. Please ask the owner to pay.",
    reminder: {
      trial_ending: (days: number) => `⏳ Your OCTO free trial ends ${days === 1 ? 'tomorrow' : `in ${days} days`}. Set up auto-pay to keep things running.`,
      free_ending: (days: number) => `⏳ Your free OCTO ends ${days === 1 ? 'tomorrow' : `in ${days} days`}. Set up auto-pay to continue.`,
      renew_due: (days: number) => `⏳ Your OCTO plan ends ${days === 1 ? 'tomorrow' : `in ${days} days`} and auto-pay is not set up. Please set it up.`,
      grace: (days: number) =>
        `⚠️ Your OCTO subscription payment is due. If it is not paid in ${days} days, the bot stops taking new entries (your data stays safe).`,
      locked: () =>
        "🔒 The OCTO subscription wasn't paid, so the bot no longer takes new entries. Reports and balances still work. Pay and everything is back on.",
    },
  },
});
