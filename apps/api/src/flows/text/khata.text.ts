import { catalogue } from '../../common/i18n';

/* Dealer khata (khata.flow.ts). What the dealer reads (their own statement, the link to forward) is always Hinglish. */
export const KHATA = catalogue({
  hinglish: {
    headDealer: (company: string) => `📒 *${company}* ke saath aapka khata`,
    head: (dealer: string) => `📒 *${dealer}* — khata`,
    empty: 'Abhi koi confirmed challan ya payment nahi.',
    emptyPending: (n: number) => `\n⏳ ${n} delivery confirm baaki.`,
    billRow: (day: string, what: string, bill: string, balance: string) => `${day} · 📦 ${what} · Bill ${bill} → Baaki ${balance}`,
    amountMissing: '_amount baaki_',
    payRow: (day: string, what: string, paid: string, balance: string) => `${day} · 💸 ${what} ${paid} → Baaki ${balance}`,
    unpriced: (n: number, dealer: string) => `ℹ️ ${n} challan ka bill amount nahi likha — bhejein: "${dealer} bill 45000"`,
    pending: (n: number) => `⏳ ${n} delivery dealer confirm baaki (khata mein nahi)`,
    columns: '_Date · Maal/Payment · Bill · Baaki_',
    earlier: (n: number) => `…pehle ki ${n} entries\n`,
    totals: (billed: string, paid: string, due: string) => `Total bill: ${billed} · Paid: ${paid}\n*Balance Due: ${due}*`,
    noDealers: 'Abhi koi dealer nahi. Dealer ka contact share karein (📎 → Contact), phir 🚚 Dealer chunein.',
    whichDealer: '📒 Kaunse dealer ka khata?',
    pickDealer: 'Dealer chunein',
    linkButton: '🔗 Balance link bhejo',
    payButton: '💸 Payment likho',
    noDealer: 'Dealer nahi mila.',
    nothingDue: (dealer: string) => `✅ ${dealer} ka kuch baaki nahi.`,
    payFull: (amount: string) => `Poora ${amount}`,
    howMuch: (dealer: string, due: string) =>
      `💸 *${dealer}* ko kitna diya? Baaki ${due}.\nPoora diya to dabayein, warna amount bolein ya likhein (jaise "50000").`,
    noUnpriced: (dealer: string) => `${dealer} ka koi challan bina amount ke nahi mila.`,
    billSet: (items: string, amount: string, dealer: string, due: string) => `🧾 ${items} ka bill ${amount} likh diya. ${dealer} Balance Due: *${due}*`,
    billSaved: (amount: string, items: string) => `🧾 Bill ${amount} save · ${items}`,
    dueLine: (dealer: string, due: string) => `\n📒 ${dealer} Balance Due: *${due}*`,
  },
  en: {
    headDealer: (company: string) => `📒 Your account with *${company}*`,
    head: (dealer: string) => `📒 *${dealer}* — account`,
    empty: 'No confirmed challan or payment yet.',
    emptyPending: (n: number) => `\n⏳ ${n} ${n === 1 ? 'delivery' : 'deliveries'} awaiting confirmation.`,
    billRow: (day: string, what: string, bill: string, balance: string) => `${day} · 📦 ${what} · Bill ${bill} → Due ${balance}`,
    amountMissing: '_amount pending_',
    payRow: (day: string, what: string, paid: string, balance: string) => `${day} · 💸 ${what} ${paid} → Due ${balance}`,
    unpriced: (n: number, dealer: string) => `ℹ️ No bill amount for ${n} ${n === 1 ? 'challan' : 'challans'} — send: "${dealer} bill 45000"`,
    pending: (n: number) => `⏳ ${n} ${n === 1 ? 'delivery' : 'deliveries'} awaiting dealer confirmation (not in the account)`,
    columns: '_Date · Material/Payment · Bill · Due_',
    earlier: (n: number) => `…${n} earlier entries\n`,
    totals: (billed: string, paid: string, due: string) => `Total bill: ${billed} · Paid: ${paid}\n*Balance Due: ${due}*`,
    noDealers: "No dealers yet. Share the dealer's contact (📎 → Contact), then choose 🚚 Dealer.",
    whichDealer: "📒 Which dealer's account?",
    pickDealer: 'Pick a dealer',
    linkButton: '🔗 Send balance link',
    payButton: '💸 Record payment',
    noDealer: 'Dealer not found.',
    nothingDue: (dealer: string) => `✅ Nothing is due to ${dealer}.`,
    payFull: (amount: string) => `Full ${amount}`,
    howMuch: (dealer: string, due: string) =>
      `💸 How much did you pay *${dealer}*? Due ${due}.\nIf you paid in full, tap the button; otherwise say or type the amount (e.g. "50000").`,
    noUnpriced: (dealer: string) => `No challan without an amount was found for ${dealer}.`,
    billSet: (items: string, amount: string, dealer: string, due: string) => `🧾 Bill of ${amount} recorded for ${items}. ${dealer} Balance Due: *${due}*`,
    billSaved: (amount: string, items: string) => `🧾 Bill ${amount} saved · ${items}`,
    dueLine: (dealer: string, due: string) => `\n📒 ${dealer} Balance Due: *${due}*`,
  },
});

/** The balance link for the owner to forward: the dealer reads it, so it is Hinglish whatever the owner's setting. */
export const dealerLink = (dealer: string, url: string, due: string) =>
  `🔗 *${dealer}* ka khata link (30 din valid):\n${url}\n\nBalance Due: *${due}*. Ye message dealer ko forward kar dein — bina login khul jayega.`;
