import { catalogue } from '../../common/i18n';

/*
 * Material receiving (material.flow.ts). The owner / supervisor's replies follow their
 * language; what goes to a dealer is always sent in Hinglish (MATERIAL('hinglish')).
 */
export const MATERIAL = catalogue({
  hinglish: {
    // to the owner / supervisor who logged it
    dealerOnly: 'Ye button dealer ke liye hai.',
    verifyLater: 'Theek hai, dealer verification baad mein. Entry PENDING rahegi.',
    askWhat: 'Kya material aaya? Jaise: "200 bori UltraTech cement aaya Rakesh Traders se" + challan photo',
    logged: (items: string, dealer: string, site: string, indentNo?: number) =>
      `📦 *Logged:* ${items} from ${dealer} · ${site}${indentNo ? `\n🔗 Indent #${indentNo} ka maal — indent DELIVERED` : ''}`,
    askDealerName: 'Dealer ka naam bhi bata dein (jaise "Rakesh Traders se").',
    askDealerPhone: (dealer: string) => `${dealer} ka WhatsApp number bhejein — unse delivery confirm karwayenge.`,
    orSkip: ' (ya "skip")',
    pendingDealer: (dealer: string) => `Status: ⏳ PENDING_DEALER — ${dealer} ko confirm ke liye bheja.`,
    sentToDealer: (dealer: string) => `✅ ${dealer} ko delivery confirm ke liye bheja.`,
    tenDigits: '10 digit mobile number bhejein, ya "skip".',
    numberSaved: (dealer: string) => `✅ Number save. ${dealer} ko delivery confirm ke liye bheja.`,

    // to the dealer (always Hinglish)
    pingDealer: (company: string | undefined, site: string, items: string) =>
      `🚚 *Delivery confirm karein*\n${company}: ${site} site par aapka maal receive hua:\n*${items}*`,
    challan: (n: string) => `\nChallan: ${n}`,
    vehicle: (n: string) => `\nGaadi: ${n}`,
    receivedBy: (by: string, time: string) => `\nReceived by ${by} at ${time}`,
    receivedBySite: 'site',
    btnConfirm: 'Confirm Delivery',
    btnDispute: 'Dispute / Wrong Qty',
    footer: 'OCTO · zero signup verification',
    notYours: 'Ye delivery aapke naam par nahi mili.',
    alreadyConfirmed: '✅ Ye delivery pehle hi confirm ho chuki hai.',
    thanks: (items: string) => `🙏 Dhanyavaad! Delivery confirm ho gayi (${items}).`,
    whatWrong: 'Kya galat hai? Sahi quantity ya note likh ke / bol ke bhejein.',
    noteSent: '📝 Note Malik tak pahuncha diya. Dhanyavaad.',

    // to the supervisor who logged it, and to the owner
    verified: (dealer: string, items: string, site: string | undefined) => `✅ *VERIFIED* — ${dealer} ne confirm kiya: ${items} · ${site}`,
    askAmount: (dealer: string) => `\n💰 Is challan ka bill amount kitna hai? (${dealer} ke khate ke liye — ya "skip")`,
    disputeAlert: (dealer: string, site: string | undefined, items: string) =>
      `⚠️ *Delivery dispute* — ${dealer} ne ${site} ki entry "${items}" ko galat bataya. Unka note aate hi bhejenge.`,
    disputeNote: (dealer: string, note: string, items: string) => `📝 *${dealer} ka dispute note:* "${note}"\nEntry: ${items}`,
  },
  en: {
    dealerOnly: 'This button is for the dealer.',
    verifyLater: 'OK, dealer verification later. The entry stays PENDING.',
    askWhat: 'What material arrived? E.g. "200 bags UltraTech cement from Rakesh Traders" + challan photo',
    logged: (items: string, dealer: string, site: string, indentNo?: number) =>
      `📦 *Logged:* ${items} from ${dealer} · ${site}${indentNo ? `\n🔗 Material for indent #${indentNo} — indent DELIVERED` : ''}`,
    askDealerName: 'Please also tell me the dealer\'s name (e.g. "from Rakesh Traders").',
    askDealerPhone: (dealer: string) => `Send ${dealer}'s WhatsApp number — we'll ask them to confirm the delivery.`,
    orSkip: ' (or "skip")',
    pendingDealer: (dealer: string) => `Status: ⏳ PENDING_DEALER — sent to ${dealer} to confirm.`,
    sentToDealer: (dealer: string) => `✅ Sent to ${dealer} to confirm the delivery.`,
    tenDigits: 'Send a 10-digit mobile number, or "skip".',
    numberSaved: (dealer: string) => `✅ Number saved. Sent to ${dealer} to confirm the delivery.`,

    pingDealer: (company: string | undefined, site: string, items: string) =>
      `🚚 *Please confirm the delivery*\n${company}: your material was received at the ${site} site:\n*${items}*`,
    challan: (n: string) => `\nChallan: ${n}`,
    vehicle: (n: string) => `\nVehicle: ${n}`,
    receivedBy: (by: string, time: string) => `\nReceived by ${by} at ${time}`,
    receivedBySite: 'site',
    btnConfirm: 'Confirm Delivery',
    btnDispute: 'Dispute / Wrong Qty',
    footer: 'OCTO · zero signup verification',
    notYours: 'This delivery was not found under your name.',
    alreadyConfirmed: '✅ This delivery is already confirmed.',
    thanks: (items: string) => `🙏 Thank you! The delivery is confirmed (${items}).`,
    whatWrong: "What's wrong? Type or say the correct quantity or a note.",
    noteSent: '📝 Your note has been passed to the owner. Thank you.',

    verified: (dealer: string, items: string, site: string | undefined) => `✅ *VERIFIED* — ${dealer} confirmed: ${items} · ${site}`,
    askAmount: (dealer: string) => `\n💰 What is the bill amount for this challan? (for ${dealer}'s account — or "skip")`,
    disputeAlert: (dealer: string, site: string | undefined, items: string) =>
      `⚠️ *Delivery dispute* — ${dealer} says the ${site} entry "${items}" is wrong. We'll send their note as soon as it arrives.`,
    disputeNote: (dealer: string, note: string, items: string) => `📝 *Dispute note from ${dealer}:* "${note}"\nEntry: ${items}`,
  },
});
