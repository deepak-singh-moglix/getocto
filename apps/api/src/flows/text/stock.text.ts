import { catalogue } from '../../common/i18n';
import type { RowField } from '../stock';

/** "1 day", "3 days". */
const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;

/* Site stock: the register page check (stock.ts) and the stock replies (stock.flow.ts). */
export const STOCK = catalogue({
  hinglish: {
    // stock.ts: the page as a table, its checks and row labels
    mismatch: (day: string, written: string, expected: string) => `⚠️ ${day}: register mein ${written}, hisaab se ${expected}`,
    tableHead: 'Date   Aaya Kharch Bacha',
    rowOpening: (n: number) => `opening ${n}`,
    rowReceived: (n: number) => `aaya ${n}`,
    rowUsed: (n: number) => `kharch ${n}`,
    rowBalance: (n: number) => `bacha ${n}`,
    rowEmpty: 'khali',
    fields: { opening: 'Opening', received: 'Aaya', used: 'Kharch', balance: 'Bacha' } as Record<RowField, string>,

    // reading and reviewing a page
    stockButton: '📦 Stock dekhein',
    unreadable: '📒 Register ki photo saaf nahi padh paaye. Poora page, seedha aur roshni mein lekar dobara bhejein.',
    reviewHead: (material: string, site: string) => `📒 *${material} register padha*${site ? ` · ${site}` : ''}`,
    allOk: '✅ Hisaab sahi: har line ka bacha mil gaya',
    onSave: '*Save karne par:*',
    btnSaveAfter: (n: number) => `✅ Save (bacha ${n})`,
    btnRegister: (n: number) => `📒 Register: ${n}`,
    btnEditLine: '✏️ Line badlo',
    btnSaveOk: '✅ Sahi hai, save',
    btnMisread: '❌ Galat padha',
    askWhich: (after: string, written: string) => `Stock ${after} hoga, register mein ${written} likha hai. Kaunsa sahi hai?`,
    askSave: 'Save karein?',

    // saving
    notFound: 'Ye register page nahi mila.',
    alreadySaved: '✅ Ye page pehle hi save ho chuka hai.',
    cantSave: 'Ye page ab save nahi ho sakta. Photo dobara bhejein.',
    savedHead: (material: string) => `✅ *Register save ho gaya* · ${material}`,
    savedOpening: (qty: string, day: string) => `• Opening: ${qty} (${day})`,
    usedDays: (n: number, qty: string) => `• Kharch ${n} din: ${qty}`,
    received: (what: string) => `• Maal aaya: ${what}`,
    savedAdjust: (signed: string, unit: string) => `• Register ke hisaab se ${signed} ${unit} adjust kiya`,
    stockNow: (material: string, qty: string, low: string) => `📦 *${material} stock abhi: ${qty}*${low}`,

    // the dealer of a delivery read off the page
    deliveredOn: (day: string, qty: string, material: string) => `📦 ${day} ko ${qty} ${material} aaya.`,
    askDealerName: (what: string) => `${what} Dealer ka naam bata dein (jaise "Rakesh Traders"), ya "skip".`,
    writtenInRegister: 'Register mein likha',
    dealerUnknown: 'Naam nahi pata',
    whichDealer: (what: string) => `${what} Kis dealer se?`,
    pickDealer: 'Dealer chunein',
    dealerChosen: 'Is delivery ka dealer pehle hi chuna ja chuka hai.',
    noDealerOk: 'Theek hai, delivery dealer ke bina save hai.',

    // fixing a line
    whichLine: 'Kaunsi line badalni hai?',
    misreadDrop: '❌ Galat padha, chhodo',
    pickLine: 'Line chunein',
    back: '← Wapas',
    whatChange: (row: string) => `${row}\nKya badlein?`,
    askNumber: (day: string, field: string, unit: string, now: string) => `${day} ka sahi *${field}* bhejein (bas number, ${unit} mein).${now}`,
    nowValue: (n: number) => ` Abhi: ${n}`,
    cancelled: 'Theek hai, kuch save nahi kiya. Page seedha aur roshni mein lekar photo dobara bhejein.',
    undone: '↩️ Hata diya. Stock pehle jaisa ho gaya.',
    alreadyUndone: 'Ye pehle hi hata diya gaya hai.',
    draftSaved: '✅ Ye page save ho chuka hai. Badalna ho to [Undo] karke photo dobara bhejein.',
    draftDropped: 'Ye page chhod diya gaya tha. Photo dobara bhejein.',

    // use typed in chat, and the stock reply
    askUsed: 'Kitna maal laga? Jaise: "aaj 50 bori cement laga"',
    usedHead: (site: string) => `📉 *Kharch likha* · ${site}`,
    usedLine: (material: string, qty: string, left: string, low: string) => `• ${material} ${qty} → bacha ${left}${low}`,
    usedNoStock: (material: string, qty: string) => `• ${material} ${qty} likha · bacha: pata nahi`,
    addIn: (material: string, unit: string) =>
      `\nℹ️ ${material} aaya hua likha nahi hai, isliye bacha nahi bata sakte. Aane par likhein: "100 ${unit} ${material.toLowerCase()} aaya", ya stock register ki photo bhejein.`,
    askDir: (items: string) => `📦 ${items}: ye site par *aaya* ya *laga* (kharch hua)?`,
    dirIn: '📥 Aaya',
    dirOut: '📉 Laga',
    dirGone: 'Ye sawaal purana ho gaya. Dobara likhein, jaise "600 ltr diesel aaya" ya "600 ltr diesel laga".',
    noStock: (site: string, filtered: boolean) =>
      `📦 ${site}: abhi ${filtered ? 'is maal ka ' : ''}koi stock record nahi.\nStock register ki photo bhejein, ya likhein: "aaj 50 bori cement laga".`,
    stockHead: (site: string) => `📦 *${site} stock*`,
    rate: (material: string, qty: string) => `${material} roz ~${qty}`,
    rates: (list: string) => `Kharch: ${list}`,
    runningOut: (materials: string, n: number) => `⚠️ ${materials} ${n} din mein khatam ho sakta hai. Indent bhejein.`,
    minusStock: '? = aaya hua maal likha nahi, isliye bacha nahi pata. Aane par likhein ("1000 ltr diesel aaya") ya register ki photo bhejein.',
    lowLong: (n: number) => ` ⚠️ ~${n} din ka`,

    // planLines: what saving a page will do
    planOpening: (qty: string, day: string, already: boolean) => `• Opening ${qty} (${day})${already ? ': pehle se hai' : ''}`,
    planReplacing: (n: number) => ` (${n} din ki purani entry badlegi)`,
    planSame: (n: number) => `• ${n} din ka kharch pehle se same hai`,
    planDuplicate: (n: number) => `• ${n} delivery pehle se logged hai, dobara nahi judegi`,
  },
  en: {
    mismatch: (day: string, written: string, expected: string) => `⚠️ ${day}: register says ${written}, calculated ${expected}`,
    tableHead: 'Date     In  Used    Bal',
    rowOpening: (n: number) => `opening ${n}`,
    rowReceived: (n: number) => `in ${n}`,
    rowUsed: (n: number) => `used ${n}`,
    rowBalance: (n: number) => `left ${n}`,
    rowEmpty: 'empty',
    fields: { opening: 'Opening', received: 'Received', used: 'Used', balance: 'Balance' } as Record<RowField, string>,

    stockButton: '📦 View stock',
    unreadable: "📒 Couldn't read the register photo clearly. Please send it again: the full page, straight on, in good light.",
    reviewHead: (material: string, site: string) => `📒 *${material} register read*${site ? ` · ${site}` : ''}`,
    allOk: "✅ All correct: every line's balance adds up",
    onSave: '*On saving:*',
    btnSaveAfter: (n: number) => `✅ Save (left ${n})`,
    btnRegister: (n: number) => `📒 Register: ${n}`,
    btnEditLine: '✏️ Edit a line',
    btnSaveOk: '✅ Correct, save',
    btnMisread: '❌ Misread',
    askWhich: (after: string, written: string) => `Stock will be ${after}, but the register says ${written}. Which is right?`,
    askSave: 'Save it?',

    notFound: "Couldn't find this register page.",
    alreadySaved: '✅ This page is already saved.',
    cantSave: "This page can't be saved any more. Please send the photo again.",
    savedHead: (material: string) => `✅ *Register saved* · ${material}`,
    savedOpening: (qty: string, day: string) => `• Opening: ${qty} (${day})`,
    usedDays: (n: number, qty: string) => `• Used on ${days(n)}: ${qty}`,
    received: (what: string) => `• Material received: ${what}`,
    savedAdjust: (signed: string, unit: string) => `• Adjusted ${signed} ${unit} to match the register`,
    stockNow: (material: string, qty: string, low: string) => `📦 *${material} stock now: ${qty}*${low}`,

    deliveredOn: (day: string, qty: string, material: string) => `📦 ${qty} ${material} arrived on ${day}.`,
    askDealerName: (what: string) => `${what} Please tell me the dealer's name (e.g. "Rakesh Traders"), or "skip".`,
    writtenInRegister: 'Written in the register',
    dealerUnknown: "Don't know the name",
    whichDealer: (what: string) => `${what} From which dealer?`,
    pickDealer: 'Choose dealer',
    dealerChosen: 'The dealer for this delivery has already been chosen.',
    noDealerOk: 'OK, the delivery is saved without a dealer.',

    whichLine: 'Which line do you want to change?',
    misreadDrop: '❌ Misread, discard',
    pickLine: 'Choose line',
    back: '← Back',
    whatChange: (row: string) => `${row}\nWhat should change?`,
    askNumber: (day: string, field: string, unit: string, now: string) => `Send the correct *${field}* for ${day} (just the number, in ${unit}).${now}`,
    nowValue: (n: number) => ` Now: ${n}`,
    cancelled: 'OK, nothing was saved. Please send the photo again, with the page straight on and in good light.',
    undone: '↩️ Removed. Stock is back to what it was.',
    alreadyUndone: 'This has already been removed.',
    draftSaved: '✅ This page is already saved. To change it, tap [Undo] and send the photo again.',
    draftDropped: 'This page was discarded. Please send the photo again.',

    askUsed: 'How much material was used? E.g. "50 bags cement used today"',
    usedHead: (site: string) => `📉 *Usage logged* · ${site}`,
    usedLine: (material: string, qty: string, left: string, low: string) => `• ${material} ${qty} → left ${left}${low}`,
    usedNoStock: (material: string, qty: string) => `• ${material} ${qty} logged · left: unknown`,
    addIn: (material: string, unit: string) =>
      `\nℹ️ No ${material.toLowerCase()} arrivals are logged, so I can't say what's left. When it comes, type: "100 ${unit} ${material.toLowerCase()} arrived", or send a photo of the stock register.`,
    askDir: (items: string) => `📦 ${items}: did this *arrive* at site or was it *used*?`,
    dirIn: '📥 Arrived',
    dirOut: '📉 Used',
    dirGone: 'That question has expired. Type it again, like "600 ltr diesel arrived" or "600 ltr diesel used".',
    noStock: (site: string, filtered: boolean) =>
      `📦 ${site}: no stock record${filtered ? ' for this material' : ''} yet.\nSend a photo of the stock register, or type: "50 bags cement used today".`,
    stockHead: (site: string) => `📦 *${site} stock*`,
    rate: (material: string, qty: string) => `${material} ~${qty}/day`,
    rates: (list: string) => `Usage: ${list}`,
    runningOut: (materials: string, n: number) => `⚠️ ${materials} may run out in ${days(n)}. Send an indent.`,
    minusStock: '? = no arrivals logged, so what\'s left is unknown. Type it when it comes ("1000 ltr diesel arrived") or send a photo of the register.',
    lowLong: (n: number) => ` ⚠️ ~${days(n)} left`,

    planOpening: (qty: string, day: string, already: boolean) => `• Opening ${qty} (${day})${already ? ': already there' : ''}`,
    planReplacing: (n: number) => ` (replaces the old entry for ${days(n)})`,
    planSame: (n: number) => `• Usage for ${days(n)} is already the same`,
    planDuplicate: (n: number) => `• ${n} ${n === 1 ? 'delivery is' : 'deliveries are'} already logged, won't be added again`,
  },
});
