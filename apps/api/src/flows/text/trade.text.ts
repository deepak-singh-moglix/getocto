import { catalogue } from '../../common/i18n';
import { TradeJob } from '../../schemas';

/*
 * Trade subcontractors (plumber, electrician …) always read Hinglish: they are outside the
 * customer's firm. The supervisor / owner who verifies or pays reads their own language.
 */
export const TRADE = catalogue({
  hinglish: {
    // ── to the trade ──
    greet: (name: string) => `🙏 Namaste ${name}! Kaam ki photo, naap ya payment request yahan bhejein.`,
    help: (name: string) =>
      `🙏 ${name} ji — kaam ki photo + "2nd floor bathroom fitting complete", naap "tile 450 sqft", ya "40000 payment chahiye" bhejein. "Mera hisaab" se poora khata.`,
    noSite: 'Aap abhi kisi site se jude nahi hain. Malik se kahein aapko site par add karein.',
    payoutReceived: (amount: string, site: string) =>
      `💸 ${amount} ki payment request mili (${site}). Supervisor site par verify karenge, phir Malik ko jayegi.`,
    workReceived: (work: string | null, qty: string, site: string) => `✅ Kaam ki update mili: "${work}"${qty} · ${site}. Supervisor verify karenge.`,
    tradeVerifiedPayout: (by: string) => `✅ ${by} ne site par verify kiya. Payment request Malik ke paas hai.`,
    tradeVerifiedWork: (work: string | null | undefined, by: string) => `✅ Aapka kaam "${work}" ${by} ne verify kar diya.`,
    tradeRejectedPayout: (by: string, amount: string) => `❌ ${by} ne aapki ${amount} ki request site par sahi nahi paayi. Unse baat karein.`,
    tradeRejectedWork: (by: string, work: string | null | undefined) => `❌ ${by} ne aapki update "${work}" site par sahi nahi paayi. Unse baat karein.`,
    tradePaid: (net: string, split: string) => `💸 Payment approve: ${net}${split}. Dhanyavaad 🙏`,
    paidSplit: (amount: string, adv: string) => ` (${amount} − advance ${adv})`,

    // ── to the supervisor / owner ──
    payoutWhat: (amount: string, work: string) => `💸 *Payment request ${amount}*${work}`,
    workWhat: (work: string, qty: string) => `🔧 *Kaam update:* ${work}${qty}`,
    checkOnSite: (what: string, site: string) => `${what} · ${site}\nSite par check karke batayein:`,
    btnVerified: '✅ Verified on Site',
    btnWrong: '❌ Galat hai',
    notFound: 'Ye request nahi mili.',
    alreadyRejected: 'Ye pehle hi reject ho chuka hai.',
    alreadyVerified: 'Ye pehle hi verify ho chuka hai.',
    verifiedPayout: (name: string, amount: string) => `✅ Verified · ${name}: ${amount} payment — Malik ko bheja`,
    verifiedWork: (name: string, work: string | null | undefined) => `✅ Verified · ${name}: ${work}`,
    rejected: (name: string) => `❌ ${name} ki request galat mark ki.`,
    ownerRequest: (amount: string, work: string, verifier: string) => `Request: ${amount}${work}\n✅ Verified by ${verifier}\n`,
    ownerAdvance: (deduct: string) => `Advance pehle diya: −${deduct}\n`,
    ownerNet: (net: string) => `*Net Payable: ${net}*`,
    btnPay: (net: string) => `💸 Pay ${net}`,
    btnLater: '⏸️ Baad mein',
    ownerOnly: 'Payment sirf Malik kar sakte hain.',
    alreadyPaid: (amount: string) => `Ye payment pehle hi ho chuki hai (${amount}).`,
    verifyFirst: 'Pehle supervisor site par verify karenge.',
    paid: (name: string, net: string, adv: string | null) => `✅ ${name} ko ${net} payment${adv ? ` (advance ${adv} kata)` : ''} — Labour mein save.`,
    later: (name: string) => `⏸️ Theek hai, ${name} ki payment baad mein. "${name} hisaab" se dekh sakte hain.`,

    // ── statement (the trade's own, or the owner asking about one) ──
    stHead: (name: string, trade: string, works: number, verified: number) =>
      `📒 *${name}* (${trade}) — hisaab\nKaam updates: ${works} (${verified} verified)\n`,
    stPaid: (requested: string, paid: string, deducted: string | null) =>
      `Payment maangi: ${requested} · Mili: ${paid}${deducted ? ` (+ advance adjust ${deducted})` : ''}\n`,
    stPending: (amount: string) => `⏳ Pending: ${amount}\n`,
    stAdvance: (amount: string) => `Advance baaki (adjust hoga): ${amount}\n`,
    stRecent: (lines: string) => `\n_Recent:_\n${lines}`,
    status: {
      PENDING_VERIFY: '⏳ verify baaki',
      VERIFIED: '✅ verified',
      REJECTED: '❌ galat',
      PAID: '💸 paid',
    } as Record<TradeJob['status'], string>,
  },
  en: {
    greet: (name: string) => `🙏 Hello ${name}! Send work photos, measurements or payment requests here.`,
    help: (name: string) =>
      `🙏 ${name} — send a work photo + "2nd floor bathroom fitting complete", a measurement "tile 450 sqft", or "40000 payment needed". "My statement" shows your full account.`,
    noSite: "You aren't linked to any site yet. Ask the owner to add you to a site.",
    payoutReceived: (amount: string, site: string) =>
      `💸 Payment request for ${amount} received (${site}). The supervisor will verify on site, then it goes to the owner.`,
    workReceived: (work: string | null, qty: string, site: string) => `✅ Work update received: "${work}"${qty} · ${site}. The supervisor will verify it.`,
    tradeVerifiedPayout: (by: string) => `✅ ${by} verified it on site. The payment request is with the owner.`,
    tradeVerifiedWork: (work: string | null | undefined, by: string) => `✅ ${by} verified your work "${work}".`,
    tradeRejectedPayout: (by: string, amount: string) => `❌ ${by} found your request for ${amount} incorrect on site. Please speak to them.`,
    tradeRejectedWork: (by: string, work: string | null | undefined) => `❌ ${by} found your update "${work}" incorrect on site. Please speak to them.`,
    tradePaid: (net: string, split: string) => `💸 Payment approved: ${net}${split}. Thank you 🙏`,
    paidSplit: (amount: string, adv: string) => ` (${amount} − advance ${adv})`,

    payoutWhat: (amount: string, work: string) => `💸 *Payment request ${amount}*${work}`,
    workWhat: (work: string, qty: string) => `🔧 *Work update:* ${work}${qty}`,
    checkOnSite: (what: string, site: string) => `${what} · ${site}\nPlease check on site and confirm:`,
    btnVerified: '✅ Verified on Site',
    btnWrong: '❌ Incorrect',
    notFound: 'Request not found.',
    alreadyRejected: 'This has already been rejected.',
    alreadyVerified: 'This has already been verified.',
    verifiedPayout: (name: string, amount: string) => `✅ Verified · ${name}: ${amount} payment — sent to the owner`,
    verifiedWork: (name: string, work: string | null | undefined) => `✅ Verified · ${name}: ${work}`,
    rejected: (name: string) => `❌ Marked ${name}'s request as incorrect.`,
    ownerRequest: (amount: string, work: string, verifier: string) => `Request: ${amount}${work}\n✅ Verified by ${verifier}\n`,
    ownerAdvance: (deduct: string) => `Advance already given: −${deduct}\n`,
    ownerNet: (net: string) => `*Net Payable: ${net}*`,
    btnPay: (net: string) => `💸 Pay ${net}`,
    btnLater: '⏸️ Later',
    ownerOnly: 'Only the owner can make payments.',
    alreadyPaid: (amount: string) => `This payment has already been made (${amount}).`,
    verifyFirst: 'The supervisor needs to verify it on site first.',
    paid: (name: string, net: string, adv: string | null) => `✅ ${net} paid to ${name}${adv ? ` (advance ${adv} deducted)` : ''} — saved under Labour.`,
    later: (name: string) => `⏸️ OK, ${name}'s payment later. You can see it with "${name} hisaab".`,

    stHead: (name: string, trade: string, works: number, verified: number) =>
      `📒 *${name}* (${trade}) — statement\nWork updates: ${works} (${verified} verified)\n`,
    stPaid: (requested: string, paid: string, deducted: string | null) =>
      `Payment requested: ${requested} · Received: ${paid}${deducted ? ` (+ advance adjusted ${deducted})` : ''}\n`,
    stPending: (amount: string) => `⏳ Pending: ${amount}\n`,
    stAdvance: (amount: string) => `Advance outstanding (to be adjusted): ${amount}\n`,
    stRecent: (lines: string) => `\n_Recent:_\n${lines}`,
    status: {
      PENDING_VERIFY: '⏳ to verify',
      VERIFIED: '✅ verified',
      REJECTED: '❌ incorrect',
      PAID: '💸 paid',
    } as Record<TradeJob['status'], string>,
  },
});
