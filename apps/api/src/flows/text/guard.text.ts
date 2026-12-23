import { catalogue } from '../../common/i18n';

/* Fraud-shield replies and the owner's alerts (recycled parchi photo, rate spike). */
export const GUARD = catalogue({
  hinglish: {
    ownerOnly: 'Ye sirf Malik ke liye hai.',
    approved: '✅ Theek hai, entry approve kar di. Flag hata diya.',
    removed: '🗑️ Entry hata di (reversed). Hisaab se nikal gayi.',
    notFound: 'Alert nahi mila.',
    oldPhoto: '1️⃣ Pehle wali photo',
    newPhoto: '2️⃣ Abhi wali photo',
    viewBoth: '🖼️ View Both Photos',
    approveAnyway: '✅ Approve Anyway',
    removeEntry: '🗑️ Entry Hatao',
    alreadyDecided: (approved: boolean) => `Ye alert pehle hi ${approved ? 'approve' : 'reject'} ho chuka hai.`,
    decide: 'Dono photo dekh li? Faisla karein:',
    duplicate: (by: string, amount: string, when: string) =>
      `🕵️ *Duplicate parchi?* ${by} ne abhi jo photo bheji${amount ? ` (${amount})` : ''} vo ${when} ki ek purani photo jaisi hai. Entry save hai — dono photo dekh kar faisla karein.`,
    rateSpike: (site: string, item: string, rate: string, unit: string, n: number, avg: string, pct: number, category: string) =>
      `📈 *Rate check:* ${site} par ${item} ${rate}/${unit} laga, pichhle ${n} entries ka average ${avg} hai (+${pct}%). ${category}`,
  },
  en: {
    ownerOnly: 'This is only for the owner.',
    approved: '✅ Okay, the entry is approved and the flag removed.',
    removed: '🗑️ Entry removed (reversed). It is out of the accounts.',
    notFound: 'Alert not found.',
    oldPhoto: '1️⃣ Earlier photo',
    newPhoto: '2️⃣ New photo',
    viewBoth: '🖼️ View Both Photos',
    approveAnyway: '✅ Approve Anyway',
    removeEntry: '🗑️ Remove Entry',
    alreadyDecided: (approved: boolean) => `This alert has already been ${approved ? 'approved' : 'rejected'}.`,
    decide: 'Seen both photos? Decide:',
    duplicate: (by: string, amount: string, when: string) =>
      `🕵️ *Duplicate bill?* The photo ${by} just sent${amount ? ` (${amount})` : ''} looks like an older photo from ${when}. The entry is saved — look at both photos and decide.`,
    rateSpike: (site: string, item: string, rate: string, unit: string, n: number, avg: string, pct: number, category: string) =>
      `📈 *Rate check:* ${item} at ${site} cost ${rate}/${unit}; the average of the last ${n} entries is ${avg} (+${pct}%). ${category}`,
  },
});
