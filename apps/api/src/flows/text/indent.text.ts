import { catalogue } from '../../common/i18n';

/* Material indents. The order to the dealer is always sent in Hinglish; owner / supervisor read their own. */
export const INDENT = catalogue({
  hinglish: {
    whatMaterial: 'Kya maal chahiye? Jaise: "50 bori cement chahiye Rakesh Traders se"',
    sentForApproval: (number: number, items: string, dealer: string, site: string) =>
      `📝 *Indent #${number}* · ${items}${dealer} · ${site}\nMalik ko approval ke liye bheja ✅`,
    btnApprove: '✅ Approve & Send',
    btnEdit: '✏️ Edit Qty',
    btnHold: '⏸️ Hold',
    askOwner: (number: number, site: string, by: string, items: string, dealer: string | null) =>
      `🛒 *Indent #${number}* · ${site}\n${by} ko chahiye: *${items}*${dealer ? `\nDealer: ${dealer}` : ''}`,
    ownerOnlyApprove: 'Indent sirf Malik approve kar sakte hain.',
    notFound: 'Indent nahi mila.',
    alreadyOrdered: (number: number) => `Indent #${number} pehle hi order ho chuka hai.`,
    alreadyDelivered: (number: number) => `Indent #${number} pehle hi deliver ho chuka hai.`,
    noDealerNumber: (dealer: string) => `${dealer} ka number nahi hai.`,
    noDealers: 'Koi dealer nahi hai.',
    addDealerFirst: (why: string) => `${why} Pehle add karein: "add dealer Rakesh Traders 98xxxxxxxx"`,
    whichDealer: (number: number, dealer: string | null) =>
      `Indent #${number} kis dealer ko bhejein?${dealer ? `\n(${dealer} ka WhatsApp number nahi hai)` : ''}`,
    pickDealer: 'Dealer chunein',
    dealers: 'Dealers',
    order: (company: string, site: string | undefined, items: string, number: number) =>
      `🛒 *Order — ${company}*\nSite: ${site}\nMaal: *${items}*\nIndent #${number}. Kripya jaldi bhejein; challan site par OCTO mein log hoga.`,
    approved: (number: number, dealer: string) => `✅ Indent #${number} approve · order ${dealer} ko bhej diya.`,
    approvedTell: (number: number, items: string, dealer: string) =>
      `✅ Indent #${number} (${items}) approve ho gaya — ${dealer} ko order gaya. Maal aaye to challan photo bhejein.`,
    askQty: (number: number, items: string, multi: string | null) =>
      `✏️ Indent #${number}: ${items}\nNayi quantity bhejein, jaise "40"${multi ? ` (pehli item ke liye) ya "${multi}"` : ''}`,
    updated: (number: number, items: string, site: string | undefined) => `✏️ Indent #${number} update: *${items}* · ${site}`,
    ownerOnly: 'Ye sirf Malik ke liye hai.',
    held: (number: number) => `⏸️ Indent #${number} hold par.`,
    heldTell: (number: number, items: string) => `⏸️ Indent #${number} (${items}) abhi hold par hai — Malik se baat karein.`,
  },
  en: {
    whatMaterial: 'What material do you need? For example: "50 bags cement from Rakesh Traders"',
    sentForApproval: (number: number, items: string, dealer: string, site: string) =>
      `📝 *Indent #${number}* · ${items}${dealer} · ${site}\nSent to the owner for approval ✅`,
    btnApprove: '✅ Approve & Send',
    btnEdit: '✏️ Edit Qty',
    btnHold: '⏸️ Hold',
    askOwner: (number: number, site: string, by: string, items: string, dealer: string | null) =>
      `🛒 *Indent #${number}* · ${site}\n${by} needs: *${items}*${dealer ? `\nDealer: ${dealer}` : ''}`,
    ownerOnlyApprove: 'Only the owner can approve indents.',
    notFound: 'Indent not found.',
    alreadyOrdered: (number: number) => `Indent #${number} has already been ordered.`,
    alreadyDelivered: (number: number) => `Indent #${number} has already been delivered.`,
    noDealerNumber: (dealer: string) => `${dealer} has no phone number.`,
    noDealers: 'There are no dealers.',
    addDealerFirst: (why: string) => `${why} Add one first: "add dealer Rakesh Traders 98xxxxxxxx"`,
    whichDealer: (number: number, dealer: string | null) =>
      `Which dealer should Indent #${number} go to?${dealer ? `\n(${dealer} has no WhatsApp number)` : ''}`,
    pickDealer: 'Choose dealer',
    dealers: 'Dealers',
    order: (company: string, site: string | undefined, items: string, number: number) =>
      `🛒 *Order — ${company}*\nSite: ${site}\nMaterial: *${items}*\nIndent #${number}. Please send it soon; the challan will be logged in OCTO at the site.`,
    approved: (number: number, dealer: string) => `✅ Indent #${number} approved · order sent to ${dealer}.`,
    approvedTell: (number: number, items: string, dealer: string) =>
      `✅ Indent #${number} (${items}) approved — order sent to ${dealer}. When the material arrives, send the challan photo.`,
    askQty: (number: number, items: string, multi: string | null) =>
      `✏️ Indent #${number}: ${items}\nSend the new quantity, e.g. "40"${multi ? ` (for the first item) or "${multi}"` : ''}`,
    updated: (number: number, items: string, site: string | undefined) => `✏️ Indent #${number} updated: *${items}* · ${site}`,
    ownerOnly: 'This is for the owner only.',
    held: (number: number) => `⏸️ Indent #${number} on hold.`,
    heldTell: (number: number, items: string) => `⏸️ Indent #${number} (${items}) is on hold for now — please speak to the owner.`,
  },
});
