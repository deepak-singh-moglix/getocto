import { catalogue } from '../../common/i18n';

/*
 * The owner's daily summary and a supervisor's own accounts. The PDF's body is English in both
 * languages; only its title (`title`) follows the owner's language.
 */
export const REPORT = catalogue({
  hinglish: {
    title: 'Malik Summary',
    siteTitle: 'Site Report',
    siteSpend: (total: string) => `Kharcha: *${total}*`,
    myAccounts: (lines: string) => `📒 Aapka hisaab:\n${lines}`,
    walletLine: (site: string, given: string, spent: string, left: string) => `• ${site}: mila ${given}, kharcha ${spent}, bacha *${left}*`,
    tagUpi: (n: number) => `🧷 ${n} UPI tag karein`,
    whatNext: 'Aage kya karein?',
    share: '📤 Share PDF',
    shareAsk: (title: string) =>
      `📤 *${title}* kisko bhejna hai?\nNaam aur WhatsApp number likhein, jaise:\n_Gupta CA 98100 11111_\n\nHar kisi ko apna link jayega, aur kisne kab khola woh aapko dashboard par dikhega.`,
    shareAgain: 'Naam aur 10 digit ka number dono likhein, jaise: _Gupta CA 98100 11111_ (ya "cancel").',
    shareSent: (name: string, phone: string) => `✅ ${name} (+${phone}) ko bhej diya. Unhone khola ya nahi, dashboard ke Reports mein dikhega.`,
    shareGone: 'Yeh PDF ab nahi mila. "Report" likhein, nayi PDF aa jayegi.',
    shareOwnerOnly: 'Report share sirf malik kar sakte hain.',
    head: (date: string) => `📊 *Malik Summary — ${date}*`,
    spendToday: (all: string, cash: string, upi: string) => `💸 Aaj ka kharcha: *${all}* (Cash ${cash} · UPI ${upi})`,
    cashLeft: (engineer: string, left: string) => `   👷 ${engineer}: cash bacha *${left}*`,
    noDeliveryEntry: (amount: string, to: string) => `   📦 Material payment ${amount}${to ? ` → ${to}` : ''} — delivery entry nahi`,
    noWorkText: 'Kaam ka likhit update nahi',
    photos: (n: number) => `${n} photo`,
    labour: (l: string) => `   👷 Labour: ${l}`,
    noProgress: '   🏗️ Progress update nahi aaya',
    materialCounts: (ok: number, pending: number, disputed: number) => `📦 Material: ✅ ${ok} confirmed · ⏳ ${pending} pending · ⚠️ ${disputed} disputed`,
    upiPending: (n: number, sum: string) => `🧾 ${n} UPI payment tag baaki (${sum}) — niche [Tag] dabayein`,
    alerts: (n: number) => `🕵️ ${n} alert aaj`,
  },
  en: {
    title: 'Owner Summary',
    siteTitle: 'Site Report',
    siteSpend: (total: string) => `Spent: *${total}*`,
    myAccounts: (lines: string) => `📒 Your accounts:\n${lines}`,
    walletLine: (site: string, given: string, spent: string, left: string) => `• ${site}: received ${given}, spent ${spent}, left *${left}*`,
    tagUpi: (n: number) => `🧷 Tag ${n} UPI`,
    whatNext: 'What next?',
    share: '📤 Share PDF',
    shareAsk: (title: string) =>
      `📤 Who should get *${title}*?\nType a name and WhatsApp number, like:\n_Gupta CA 98100 11111_\n\nEach person gets their own link, and you can see on the dashboard who opened it and when.`,
    shareAgain: 'Type both a name and a 10-digit number, like: _Gupta CA 98100 11111_ (or "cancel").',
    shareSent: (name: string, phone: string) => `✅ Sent to ${name} (+${phone}). Whether they opened it shows under Reports on the dashboard.`,
    shareGone: 'That PDF is no longer here. Type "Report" for a fresh one.',
    shareOwnerOnly: 'Only the owner can share the report.',
    head: (date: string) => `📊 *Owner Summary — ${date}*`,
    spendToday: (all: string, cash: string, upi: string) => `💸 Today's spend: *${all}* (Cash ${cash} · UPI ${upi})`,
    cashLeft: (engineer: string, left: string) => `   👷 ${engineer}: cash left *${left}*`,
    noDeliveryEntry: (amount: string, to: string) => `   📦 Material payment ${amount}${to ? ` → ${to}` : ''} — no delivery entry`,
    noWorkText: 'No written work update',
    photos: (n: number) => `${n} ${n === 1 ? 'photo' : 'photos'}`,
    labour: (l: string) => `   👷 Labour: ${l}`,
    noProgress: '   🏗️ No progress update received',
    materialCounts: (ok: number, pending: number, disputed: number) => `📦 Material: ✅ ${ok} confirmed · ⏳ ${pending} pending · ⚠️ ${disputed} disputed`,
    upiPending: (n: number, sum: string) => `🧾 ${n} UPI ${n === 1 ? 'payment' : 'payments'} to tag (${sum}) — tap [Tag] below`,
    alerts: (n: number) => `🕵️ ${n} ${n === 1 ? 'alert' : 'alerts'} today`,
  },
});
