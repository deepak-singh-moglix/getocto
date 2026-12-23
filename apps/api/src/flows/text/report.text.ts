import { catalogue } from '../../common/i18n';

/*
 * The owner's daily summary and a supervisor's own accounts. The PDF's body is English in both
 * languages; only its title (`title`) follows the owner's language.
 */
export const REPORT = catalogue({
  hinglish: {
    title: 'Malik Summary',
    myAccounts: (lines: string) => `📒 Aapka hisaab:\n${lines}`,
    walletLine: (site: string, given: string, spent: string, left: string) => `• ${site}: mila ${given}, kharcha ${spent}, bacha *${left}*`,
    tagUpi: (n: number) => `🧷 ${n} UPI tag karein`,
    whatNext: 'Aage kya karein?',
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
    myAccounts: (lines: string) => `📒 Your accounts:\n${lines}`,
    walletLine: (site: string, given: string, spent: string, left: string) => `• ${site}: received ${given}, spent ${spent}, left *${left}*`,
    tagUpi: (n: number) => `🧷 Tag ${n} UPI`,
    whatNext: 'What next?',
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
