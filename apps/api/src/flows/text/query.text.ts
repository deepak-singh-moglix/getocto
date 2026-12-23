import { catalogue } from '../../common/i18n';
import { QueryPeriod } from '../../common/types';
import { ReceiptStatus } from '../../schemas';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/* What QueryFlow says: money and material totals, payee lists, cash in hand. */
export const QUERY = catalogue({
  hinglish: {
    period: {
      ALL: 'ab tak',
      TODAY: 'aaj',
      YESTERDAY: 'kal',
      WEEK: 'is hafte',
      LAST_WEEK: 'pichle hafte',
      MONTH: 'is mahine',
      LAST_MONTH: 'pichle mahine',
    } as Record<QueryPeriod, string>,
    noSites: 'Aapki koi site nahi hai, isliye hisaab nahi dikha sakte.',
    receiptStatus: {
      VERIFIED: '✅ confirmed',
      PENDING_DEALER: '⏳ dealer confirm baaki',
      AWAITING_DEALER_PHONE: '⏳ dealer number baaki',
      DISPUTED: '⚠️ disputed',
    } as Record<ReceiptStatus, string>,
    more: (n: number) => `\n…aur ${n}`,
    moreEntries: (n: number) => `\n…aur ${n} entries`,
    moreRows: (n: number) => `   …aur ${n}`,
    noQty: 'qty nahi likhi',
    deliveries: (n: number) => `${n} ${n === 1 ? 'delivery' : 'deliveries'}`,
    imprestMode: 'Site cash (imprest)',
    untaggedMode: 'UPI, site tag baaki',
    siteCash: 'Site cash',
    untaggedWhat: 'UPI (site tag baaki)',
    noName: 'Bina naam',
    material: 'maal',
    matNoChallan: (when: string, what: string, scope: string, sum: string, n: number) =>
      `📦 ${when} ${what}${scope}\nDelivery (challan) ka record nahi hai.\n💸 ${what} par kharcha (bills): *${sum}* (${n})`,
    matNone: (dealer: string | null, when: string, what: string, scope: string) =>
      `🔎 ${dealer ? `*${dealer}* se ` : ''}${when} koi ${what} receive nahi hua${scope}.\nMaal aane par bhejein, jaise "200 bori cement aaya Rakesh Traders se".`,
    matHead: (dealer: string | null, when: string, what: string, scope: string) => `📦 ${dealer ? `*${dealer}* se ` : ''}${when} ${what}${scope}`,
    dealerPaid: (name: string | null, sum: string | null) => `\n\n💸 ${name} ko payment ab tak: ${sum ? `*${sum}*` : 'koi record nahi'}`,
    matSpent: (what: string, sum: string, n: number) => `\n\n💸 ${what} par kharcha (bills): *${sum}* (${n})`,
    transfers: (lines: string) => `\n\n🚚 Transfers:\n${lines}`,
    sent: '↗️ Bheja',
    received: '↘️ Aaya',
    inTransit: ' (raste mein)',
    nameUnclear: 'Naam samajh nahi aaya. Jaise: "ab tak Ramu ko kitne diye?"',
    payeeNone: (who: string, when: string, scope: string) =>
      `🔎 ${who} ke naam se ${when} koi payment nahi mila${scope}.\nEntry mein naam likhein, jaise "Ramu ko 2000 diye".`,
    payeeHead: (who: string, when: string, total: string, scope: string) => `💸 *${who}* ko ${when}: *${total}*${scope}`,
    noPayments: (when: string, scope: string) => `🔎 ${when} koi payment record nahi hua${scope}.`,
    morePeople: (n: number) => `\n\n…aur ${n} log. Kisi ek ka poora hisaab: "Ramu ko kitna diya?"`,
    everyoneHead: (when: string, scope: string, total: string, count: number) =>
      `💸 *Kisko kitna diya* — ${when}${scope}\nTotal: *${total}* (${count} entries)`,
    noSpend: (when: string, label: string, scope: string) => `🔎 ${when}${label ? ` ${label} par` : ''} koi kharcha record nahi hua${scope}.`,
    spendHead: (when: string, label: string, scope: string, total: string, n: number) =>
      `💸 *Kharcha* — ${when}${label ? ` · ${label}` : ''}${scope}\nTotal: *${total}* (${n} ${n === 1 ? 'entry' : 'entries'})`,
    walletLine: (name: string, site: string, left: string, given: string, spent: string) => `• ${name} @ ${site}: *${left}* (diya ${given}, kharcha ${spent})`,
    cashHeadOne: (name: string, scope: string) => `💼 *${name}* ke paas site cash${scope}`,
    cashHeadAll: (scope: string) => `💼 Engineers ke paas site cash${scope}`,
    noImprest: 'Abhi koi imprest nahi diya.',
    cashTotal: (total: string) => `\nKul: *${total}*`,
    today: (scope: string, sum: string) => `📅 Aaj total kharcha${scope}: *${sum}*`,
    todaySplit: (cash: string, upi: string, n: number) => ` (Cash ${cash}, UPI ${upi}, ${n} entries)`,
  },
  en: {
    period: {
      ALL: 'so far',
      TODAY: 'today',
      YESTERDAY: 'yesterday',
      WEEK: 'this week',
      LAST_WEEK: 'last week',
      MONTH: 'this month',
      LAST_MONTH: 'last month',
    },
    noSites: "You don't have any sites, so there are no accounts to show.",
    receiptStatus: {
      VERIFIED: '✅ confirmed',
      PENDING_DEALER: '⏳ dealer to confirm',
      AWAITING_DEALER_PHONE: '⏳ dealer number pending',
      DISPUTED: '⚠️ disputed',
    },
    more: (n: number) => `\n…and ${n} more`,
    moreEntries: (n: number) => `\n…and ${n} more entries`,
    moreRows: (n: number) => `   …and ${n} more`,
    noQty: 'qty not noted',
    deliveries: (n: number) => `${n} ${n === 1 ? 'delivery' : 'deliveries'}`,
    imprestMode: 'Site cash (imprest)',
    untaggedMode: 'UPI, site tag pending',
    siteCash: 'Site cash',
    untaggedWhat: 'UPI (site tag pending)',
    noName: 'No name',
    material: 'material',
    matNoChallan: (when: string, what: string, scope: string, sum: string, n: number) =>
      `📦 ${cap(what)} — ${when}${scope}\nNo delivery (challan) on record.\n💸 Spent on ${what} (bills): *${sum}* (${n})`,
    matNone: (dealer: string | null, when: string, what: string, scope: string) =>
      `🔎 No ${what} received${dealer ? ` from *${dealer}*` : ''} ${when}${scope}.\nWhen material arrives, send it like "200 bags cement from Rakesh Traders".`,
    matHead: (dealer: string | null, when: string, what: string, scope: string) => `📦 ${cap(what)}${dealer ? ` from *${dealer}*` : ''} — ${when}${scope}`,
    dealerPaid: (name: string | null, sum: string | null) => `\n\n💸 Paid to ${name} so far: ${sum ? `*${sum}*` : 'no record'}`,
    matSpent: (what: string, sum: string, n: number) => `\n\n💸 Spent on ${what} (bills): *${sum}* (${n})`,
    transfers: (lines: string) => `\n\n🚚 Transfers:\n${lines}`,
    sent: '↗️ Sent',
    received: '↘️ Received',
    inTransit: ' (in transit)',
    nameUnclear: 'Couldn\'t catch the name. For example: "how much have we paid Ramu so far?"',
    payeeNone: (who: string, when: string, scope: string) =>
      `🔎 No payment found in ${who}'s name ${when}${scope}.\nPut the name in the entry, like "paid Ramu 2000".`,
    payeeHead: (who: string, when: string, total: string, scope: string) => `💸 Paid to *${who}* ${when}: *${total}*${scope}`,
    noPayments: (when: string, scope: string) => `🔎 No payments recorded ${when}${scope}.`,
    morePeople: (n: number) => `\n\n…and ${n} more people. For one person's full account: "how much did we pay Ramu?"`,
    everyoneHead: (when: string, scope: string, total: string, count: number) =>
      `💸 *Who got paid what* — ${when}${scope}\nTotal: *${total}* (${count} entries)`,
    noSpend: (when: string, label: string, scope: string) => `🔎 No spend recorded${label ? ` on ${label}` : ''} ${when}${scope}.`,
    spendHead: (when: string, label: string, scope: string, total: string, n: number) =>
      `💸 *Spend* — ${when}${label ? ` · ${label}` : ''}${scope}\nTotal: *${total}* (${n} ${n === 1 ? 'entry' : 'entries'})`,
    walletLine: (name: string, site: string, left: string, given: string, spent: string) => `• ${name} @ ${site}: *${left}* (given ${given}, spent ${spent})`,
    cashHeadOne: (name: string, scope: string) => `💼 Site cash with *${name}*${scope}`,
    cashHeadAll: (scope: string) => `💼 Site cash with engineers${scope}`,
    noImprest: 'No imprest given yet.',
    cashTotal: (total: string) => `\nTotal: *${total}*`,
    today: (scope: string, sum: string) => `📅 Total spend today${scope}: *${sum}*`,
    todaySplit: (cash: string, upi: string, n: number) => ` (Cash ${cash}, UPI ${upi}, ${n} entries)`,
  },
});
