import { catalogue } from '../../common/i18n';

/*
 * Owner onboarding and admin replies (sites, supervisors, dealers, trades). Dealers and trades
 * are outside the customer's firm: their welcome and help (TRADE_HELP, dealerWelcome,
 * tradeWelcome) are always sent in Hinglish.
 */
export const ADMIN = catalogue({
  hinglish: {
    ownerHelp: `🤖 *OCTO — aapka site munshi*
Bas WhatsApp par bolo ya bhejo:
• 💰 "Sunil ko 20000 diye Jhatikara ke liye" — imprest
• 🧾 UPI screenshot forward karo — auto capture
• 📊 "Report" / "Hisaab" — aaj ka summary PDF
• 💼 "Balance" — engineers ke paas kitna cash
• 🔎 "Ab tak Ramu ko kitne diye?" — kisi ko kul kitna gaya
• 🧷 "Pending" — untagged UPI payments
• 📦 "Stock" / "Cement kitna bacha" — site ka maal
• 🏗️ "add site Sector 57"
• 📇 Supervisor / dealer / thekedar jodna: unka contact share karo (📎 → Contact)
• ↩️ "Undo" · ✏️ "3000 nahi 3500 tha"
🌐 English mein jawab chahiye? "English" likhein.`,
    supervisorHelp: `🤖 *OCTO — site ka hisaab WhatsApp par*
• 🎙️ Voice note: "Aaj 5 beldar aaye 3000, aur 800 ka JCB diesel"
• 📄 Parchi ki photo bhejo
• 🧾 UPI screenshot forward karo
• 📦 "200 bori UltraTech cement aaya Rakesh Traders se" + challan photo
• 📒 Stock register ke page ki photo · "aaj 50 bori cement laga"
• 🏗️ "Plaster 400 sqft complete, 8 mistri 12 beldar" + 2 photos
• 🔎 "Ab tak Ramu ko kitne diye?"
• 💼 "Balance" · ↩️ "Undo" · ✏️ "3000 nahi 3500 tha" · 📍 "Switch site"
🌐 English mein jawab chahiye? "English" likhein.`,
    ownerWelcome: `Shuru karne ke liye bas 3 cheezein:
🎙️ Voice note bolo — "Aaj 5 beldar aaye 3000, 800 ka diesel"
📸 Bill ya UPI screenshot ki photo bhejo
📊 "Hisaab" — aaj ka poora summary
Baaki sab 📋 Menu mein hai.`,
    groupHelp: `🤖 *OCTO is group mein hai*
Site ka kharcha, UPI screenshot, maal (challan) aur kaam ki update yahin bhejein — OCTO chupchaap hisaab mein daal dega ✅
Sawal ho to *@octo* likh ke poochein:
• "@octo ab tak Ramu ko kitne bheje?"
• "@octo is mahine Rakesh Traders ko kitna diya?"
🔒 Balance aur report sirf personal chat mein aate hain.`,
    tradeHelp: `🤖 *OCTO — aapke kaam ka hisaab*
• 📷 Kaam ki photo bhejo: "2nd floor bathroom fitting complete"
• 📏 Naap bhejo: "tile 450 sqft laga"
• 💸 Payment maango: "40000 ka bill / payment chahiye"
• 🔎 "Mera hisaab" — kitna kaam, kitna mila, kitna baaki
Supervisor site par verify karenge, phir Malik payment karenge.`,
    shareContact: '📇 Unka contact share karein (📎 → Contact), phir ek tap mein role aur site chunein.\nYa likhein: "add supervisor Sunil 9876543210"',
    notAdded: 'Theek hai, kisi ko add nahi kiya.',
    askCompany: 'Company / firm ka naam bhejein (jaise "Sharma Constructions").',
    askName: (company: string) => `👍 *${company}*. Aapka naam?`,
    askOwnName: 'Apna naam bhejein (jaise "Harshit").',
    askSite: (name: string) => `👍 Shukriya ${name} ji. Pehli site ka naam? (jaise "Sector 110" ya "Jhatikara")`,
    signupCheck: (c: string, n: string, s: string) => `✅ Ek baar check kar lein:\n🏢 Company: *${c}*\n🙋 Naam: *${n}*\n🏗️ Site: *${s}*\n\nSahi hai?`,
    signupYes: '✅ Haan, sahi hai',
    signupEdit: '✏️ Badlo',
    signupWhich: 'Kya badalna hai? Neeche chunein, ya sahi naam seedha likh dein.',
    fixCompany: '🏢 Company',
    fixName: '🙋 Naam',
    fixSite: '🏗️ Site',
    askFixCompany: 'Sahi company / firm ka naam bhejein.',
    askFixName: 'Apna sahi naam bhejein.',
    askFixSite: 'Site ka sahi naam bhejein.',
    signupTextOnly: 'Abhi ye naam text mein likh dein 🙏',
    accountReady: (name: string) => `🎉 Account ban gaya, ${name} ji! 14 din free trial shuru.`,
    accountCreated: (name: string) => `🎉 Account ban gaya, ${name} ji! 14 din free trial shuru.\nAb pehli site ka naam bhejein (jaise "Jhatikara").`,
    namaste:
      '🙏 Namaste! *OCTO* mein swagat hai — site ka hisaab, bina app, sirf WhatsApp par.\n\nShuru karne ke liye apni company / firm ka naam bhejein.\n(Agar aap supervisor/dealer hain, Malik se kahein aapka number add karein.)',
    firstSiteAdded: (site: string, welcome: string) => `🏗️ Site *${site}* add ho gayi.\n\n${welcome}`,
    sampleSummary: (summary: string) =>
      `👀 Har shaam 7 baje aapko aisi *Malik Summary* aayegi. Ye *sample* hai, numbers asli nahi:\n\n${summary}\n\n_Aapki entries aate hi asli summary banegi._`,
    whoRunsSite: 'Site kaun dekhta hai?',
    hasSupervisor: '👷 Supervisor hai',
    myself: '🙋 Main khud',
    groupSite: (site: string) => `📍 Site: *${site}*`,
    noSites: 'Koi site nahi. "add site <naam>" bhejein.',
    sitesHead: '📍 Sites:',
    activeTag: ' (active)',
    ownerAddsSite: 'Site sirf Malik add kar sakte hain.',
    askSiteName: '🏗️ Nayi site ka naam bhejein (jaise "Sector 57").',
    siteAdded: (site: string) => `🏗️ Site *${site}* add ho gayi.`,
    siteExists: (site: string) => `Site *${site}* pehle se hai.`,
    ownerIsSupervisor: (name: string) =>
      `👍 Theek hai ${name} ji, site aap khud dekh rahe hain — aap hi supervisor hain.\n` +
      `Kharcha, maal, kaam aur UPI screenshot seedha yahin bhejiye. Subah haazri aur shaam 6 baje kaam ka update bhi aapse hi poochenge.\n` +
      `Baad mein kisi aur ko rakhna ho: unka contact share karein (📎 → Contact).`,
    ownerAddsSupervisor: 'Supervisor sirf Malik add kar sakte hain.',
    addSiteFirstMenu: 'Pehle site add karein: 📋 Menu → Nayi site.',
    added: 'add ho gaye',
    updated: 'update ho gaye',
    supervisorAdded: (name: string, phone: string, status: string, sites: string) => `👷 ${name} (${phone}) ${status} → ${sites}`,
    nameHint: (phone: string) => `\n\n✏️ Inka asli naam kya hai? Aise likhein: "Ramesh supervisor ${phone}"`,
    alreadyTeam: (name: string, phone: string) =>
      `ℹ️ ${phone} pehle se aapki team mein ${name} ke naam se hai, isliye dealer nahi banaya. Ek number ek hi role mein rehta hai.`,
    alreadyDealer: (phone: string) => `ℹ️ ${phone} aapke dealer ka number hai, isliye supervisor nahi banaya. Ek number ek hi role mein rehta hai.`,
    supervisorWelcome: (name: string, by: string, company: string, sites: string, help: string) =>
      `🙏 Namaste ${name}! ${by} (${company}) ne aapko OCTO par ${sites} site ke liye add kiya hai.\n\n${help}`,
    ownerAddsDealer: 'Dealer sirf Malik add kar sakte hain.',
    dealerAdded: (name: string, phone: string | null | undefined, status: string) =>
      `🚚 Dealer ${name} (${phone}) ${status}. Unhe signup ki zarurat nahi — delivery aate hi confirm ka message jayega.`,
    dealerWelcome: (name: string, company: string, by: string) =>
      `🙏 Namaste ${name}! ${company} (${by}) ab OCTO par maal ka hisaab rakhte hain. Delivery aane par yahan Confirm / Dispute ka message aayega — bas ek tap. Apna khata bhi yahin dekh sakte hain: "hisaab".`,
    askRole: (n: string, p: string) =>
      `📇 *${n}* (${p}) kaun hain?\n👷 Supervisor: site ka kharcha, maal, kaam update\n🔧 Trade/Subcon: plumber, electrician, thekedar…\n🚚 Material Dealer: maal bhejte hain, delivery confirm karenge\n_(Kisi ko add nahi karna to ignore karein)_`,
    roleSupervisor: '👷 Supervisor',
    roleTrade: '🔧 Trade/Subcon',
    roleDealer: '🚚 Material Dealer',
    ownerOnly: 'Ye sirf Malik kar sakte hain.',
    askTrade: (name: string) => `🔧 ${name} ka kaam kya hai?`,
    pickTrade: 'Trade chunein',
    optionStale: 'Ye option ab valid nahi hai. Contact dobara bhejein.',
    whichSite: (name: string) => `🏗️ ${name} kis site par kaam karenge?`,
    allSites: 'Sab sites',
    addSiteFirst: 'Pehle site add karein: "add site <naam>"',
    tradeAdded: (name: string, trade: string, status: string, sites: string) =>
      `🔧 ${name} (${trade}) ${status}${sites ? ` → ${sites}` : ''}. Kaam ki photo / payment request unki chat se aayegi, supervisor verify karenge.`,
    tradeWelcome: (name: string, by: string, company: string, trade: string, help: string) =>
      `🙏 Namaste ${name}! ${by} (${company}) ne aapko OCTO par ${trade} ke roop mein add kiya hai.\n\n${help}`,
  },
  en: {
    ownerHelp: `🤖 *OCTO — your site accountant*
Just say it or send it on WhatsApp:
• 💰 "Gave Sunil 20000 for Jhatikara" — imprest
• 🧾 Forward a UPI screenshot — captured automatically
• 📊 "Report" / "Accounts" — today's summary PDF
• 💼 "Balance" — how much cash each engineer holds
• 🔎 "How much have we paid Ramu so far?" — total paid to anyone
• 🧷 "Pending" — untagged UPI payments
• 📦 "Stock" / "How much cement is left" — site material
• 🏗️ "add site Sector 57"
• 📇 To add a supervisor / dealer / subcontractor: share their contact (📎 → Contact)
• ↩️ "Undo" · ✏️ "It was 3500, not 3000"
🌐 Prefer Hinglish replies? Type "Hinglish".`,
    supervisorHelp: `🤖 *OCTO — site accounts on WhatsApp*
• 🎙️ Voice note: "5 helpers came today 3000, and 800 JCB diesel"
• 📄 Send a photo of the bill
• 🧾 Forward a UPI screenshot
• 📦 "200 bags UltraTech cement came from Rakesh Traders" + challan photo
• 📒 Photo of a stock register page · "50 bags cement used today"
• 🏗️ "Plaster 400 sqft complete, 8 masons 12 helpers" + 2 photos
• 🔎 "How much have we paid Ramu so far?"
• 💼 "Balance" · ↩️ "Undo" · ✏️ "It was 3500, not 3000" · 📍 "Switch site"
🌐 Prefer Hinglish replies? Type "Hinglish".`,
    ownerWelcome: `To get started, just 3 things:
🎙️ Send a voice note — "5 helpers came today 3000, diesel 800"
📸 Send a photo of a bill or UPI screenshot
📊 "Accounts" — today's full summary
Everything else is in the 📋 Menu.`,
    groupHelp: `🤖 *OCTO is in this group*
Send site expenses, UPI screenshots, material (challans) and work updates here — OCTO quietly adds them to the accounts ✅
For questions, write *@octo* and ask:
• "@octo how much have we sent Ramu so far?"
• "@octo how much did we pay Rakesh Traders this month?"
🔒 Balances and reports only come in personal chat.`,
    tradeHelp: `🤖 *OCTO — accounts for your work*
• 📷 Send a photo of the work: "2nd floor bathroom fitting complete"
• 📏 Send measurements: "tile 450 sqft done"
• 💸 Ask for payment: "need payment for 40000 bill"
• 🔎 "My account" — work done, paid, and due
The supervisor will verify on site, then the owner will pay.`,
    shareContact: '📇 Share their contact (📎 → Contact), then pick the role and site in one tap.\nOr type: "add supervisor Sunil 9876543210"',
    notAdded: "Okay, I haven't added anyone.",
    askCompany: 'Send your company / firm name (e.g. "Sharma Constructions").',
    askName: (company: string) => `👍 *${company}*. Your name?`,
    askOwnName: 'Send your name (e.g. "Harshit").',
    askSite: (name: string) => `👍 Thanks, ${name}. Your first site's name? (e.g. "Sector 110" or "Jhatikara")`,
    signupCheck: (c: string, n: string, s: string) => `✅ Please check:\n🏢 Company: *${c}*\n🙋 Name: *${n}*\n🏗️ Site: *${s}*\n\nIs this right?`,
    signupYes: '✅ Yes, correct',
    signupEdit: '✏️ Change',
    signupWhich: 'What should change? Pick below, or just type the right name.',
    fixCompany: '🏢 Company',
    fixName: '🙋 Name',
    fixSite: '🏗️ Site',
    askFixCompany: 'Send the right company / firm name.',
    askFixName: 'Send your right name.',
    askFixSite: "Send the site's right name.",
    signupTextOnly: 'Please type this name as text for now 🙏',
    accountReady: (name: string) => `🎉 Your account is ready, ${name}! Your 14-day free trial has started.`,
    accountCreated: (name: string) =>
      `🎉 Your account is ready, ${name}! Your 14-day free trial has started.\nNow send the name of your first site (e.g. "Jhatikara").`,
    namaste:
      "🙏 Hello! Welcome to *OCTO* — site accounts with no app, just WhatsApp.\n\nTo get started, send your company / firm name.\n(If you're a supervisor/dealer, ask the owner to add your number.)",
    firstSiteAdded: (site: string, welcome: string) => `🏗️ Site *${site}* added.\n\n${welcome}`,
    sampleSummary: (summary: string) =>
      `👀 Every evening at 7 PM you'll get an *Owner Summary* like this. This is a *sample*, the numbers aren't real:\n\n${summary}\n\n_Your real summary starts with your first entries._`,
    whoRunsSite: 'Who looks after the site?',
    hasSupervisor: '👷 A supervisor',
    myself: '🙋 I do',
    groupSite: (site: string) => `📍 Site: *${site}*`,
    noSites: 'No sites yet. Send "add site <name>".',
    sitesHead: '📍 Sites:',
    activeTag: ' (active)',
    ownerAddsSite: 'Only the owner can add a site.',
    askSiteName: '🏗️ Send the new site\'s name (e.g. "Sector 57").',
    siteAdded: (site: string) => `🏗️ Site *${site}* added.`,
    siteExists: (site: string) => `Site *${site}* already exists.`,
    ownerIsSupervisor: (name: string) =>
      `👍 Okay ${name}, you look after the site yourself — you are the supervisor.\n` +
      `Send expenses, material, work and UPI screenshots straight here. I'll also ask you for attendance in the morning and the work update at 6 pm.\n` +
      `To put someone else in charge later: share their contact (📎 → Contact).`,
    ownerAddsSupervisor: 'Only the owner can add a supervisor.',
    addSiteFirstMenu: 'Add a site first: 📋 Menu → New site.',
    added: 'added',
    updated: 'updated',
    supervisorAdded: (name: string, phone: string, status: string, sites: string) => `👷 ${name} (${phone}) ${status} → ${sites}`,
    nameHint: (phone: string) => `\n\n✏️ What's their real name? Type it like: "Ramesh supervisor ${phone}"`,
    alreadyTeam: (name: string, phone: string) =>
      `ℹ️ ${phone} is already on your team as ${name}, so I didn't add them as a dealer. One number keeps one role.`,
    alreadyDealer: (phone: string) => `ℹ️ ${phone} is your dealer's number, so I didn't add it as a supervisor. One number keeps one role.`,
    supervisorWelcome: (name: string, by: string, company: string, sites: string, help: string) =>
      `🙏 Hello ${name}! ${by} (${company}) has added you on OCTO for the ${sites} site.\n\n${help}`,
    ownerAddsDealer: 'Only the owner can add a dealer.',
    dealerAdded: (name: string, phone: string | null | undefined, status: string) =>
      `🚚 Dealer ${name} (${phone}) ${status}. They don't need to sign up — they'll get a message to confirm each delivery.`,
    dealerWelcome: (name: string, company: string, by: string) =>
      `🙏 Hello ${name}! ${company} (${by}) now keeps material accounts on OCTO. When a delivery arrives you'll get a Confirm / Dispute message here — just one tap. You can see your account here too: "hisaab".`,
    askRole: (n: string, p: string) =>
      `📇 Who is *${n}* (${p})?\n👷 Supervisor: site expenses, material, work updates\n🔧 Trade/Subcon: plumber, electrician, subcontractor…\n🚚 Material Dealer: sends material, will confirm deliveries\n_(Ignore this if you don't want to add anyone)_`,
    roleSupervisor: '👷 Supervisor',
    roleTrade: '🔧 Trade/Subcon',
    roleDealer: '🚚 Material Dealer',
    ownerOnly: 'Only the owner can do this.',
    askTrade: (name: string) => `🔧 What work does ${name} do?`,
    pickTrade: 'Choose trade',
    optionStale: 'This option is no longer valid. Please send the contact again.',
    whichSite: (name: string) => `🏗️ Which site will ${name} work on?`,
    allSites: 'All sites',
    addSiteFirst: 'Add a site first: "add site <name>"',
    tradeAdded: (name: string, trade: string, status: string, sites: string) =>
      `🔧 ${name} (${trade}) ${status}${sites ? ` → ${sites}` : ''}. Work photos / payment requests will come from their chat; the supervisor will verify them.`,
    tradeWelcome: (name: string, by: string, company: string, trade: string, help: string) =>
      `🙏 Hello ${name}! ${by} (${company}) has added you on OCTO as ${trade}.\n\n${help}`,
  },
});
