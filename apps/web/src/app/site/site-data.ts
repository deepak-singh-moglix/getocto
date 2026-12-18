/**
 * Website content. Kept in one place so pages, structured data (JSON-LD) and the sitemap agree.
 * Claims here are product facts only: no invented customer numbers or testimonials.
 */

export const BRAND = {
  name: 'OCTO',
  legalName: 'OCTO ConTech',
  tagline: 'Construction site ka hisaab, WhatsApp par.',
  description:
    'OCTO is a WhatsApp-first site ledger for Indian builders and civil contractors. Supervisors send voice notes and bill photos; OCTO records site cash, UPI payments, material deliveries, labour and progress, and sends the owner a daily summary. No app to install.',
};

export interface Feature {
  id: string;
  icon: string;
  title: string;
  short: string;
  points: string[];
  chat: { from: 'me' | 'octo'; text: string }[];
}

export const FEATURES: Feature[] = [
  {
    id: 'site-cash',
    icon: 'wallet',
    title: 'Site cash & imprest',
    short: 'Know how much cash each engineer holds, and where every rupee went.',
    points: [
      'Owner records cash handed to a supervisor in one line: "Sunil ko 20000 diye".',
      'Supervisors log spends by voice or a bill photo; OCTO reads the amount, item and head.',
      'Live balance per engineer per site, with a passbook they can see too.',
    ],
    chat: [
      { from: 'me', text: '🎤 Voice note · "cement ke 4200 diye, 10 bori"' },
      { from: 'octo', text: '✅ Saved ₹4,200 · Material · Jhatikara\nRemaining site cash: ₹15,800' },
    ],
  },
  {
    id: 'upi',
    icon: 'phone',
    title: 'UPI payment capture',
    short: 'Forward a UPI screenshot. OCTO reads the payee, amount and UTR.',
    points: [
      'Screenshots from GPay, PhonePe, Paytm and BHIM are read automatically.',
      'Duplicate UTRs are flagged so the same payment is never booked twice.',
      'Untagged payments are listed at 7 PM so nothing stays without a site and head.',
    ],
    chat: [
      { from: 'me', text: '🖼️ UPI screenshot' },
      { from: 'octo', text: '📲 ₹18,400 to Sharma Hardware · UTR 4182…\nKis site ka hai? [Jhatikara] [Sector 57]' },
    ],
  },
  {
    id: 'material',
    icon: 'package',
    title: 'Material deliveries, confirmed by the dealer',
    short: 'Log a delivery with a challan photo. The dealer confirms it on WhatsApp.',
    points: [
      'Challan photos are read: material, quantity, challan and vehicle number.',
      'The dealer gets a Confirm / Dispute message, so short supply shows up the same day.',
      'Material indents go to the owner for approval and then straight to the dealer.',
    ],
    chat: [
      { from: 'me', text: '🖼️ Challan · "200 bori cement Rakesh Traders se aaya"' },
      { from: 'octo', text: '📦 200 bori Cement · Rakesh Traders\n⏳ Dealer confirm ke liye bheja' },
    ],
  },
  {
    id: 'dealer-khata',
    icon: 'book',
    title: 'Dealer khata',
    short: 'A running account for every dealer: billed, paid and due.',
    points: [
      'Only dealer-confirmed deliveries count towards the bill.',
      'Payments by cash or UPI are matched to the dealer automatically.',
      'Share a read-only khata link with the dealer to settle accounts faster.',
    ],
    chat: [
      { from: 'me', text: 'Rakesh Traders ka hisaab' },
      { from: 'octo', text: '📒 Rakesh Traders\nBill ₹2,76,000 · Paid ₹2,00,000\n*Baaki ₹76,000*' },
    ],
  },
  {
    id: 'labour',
    icon: 'helmet',
    title: 'Haazri & weekly hafta',
    short: 'A 9 AM group photo for attendance; weekly wages worked out for you.',
    points: [
      'OCTO asks each site for the morning haazri photo, with location.',
      'Hafta = days worked × rate − kharchi already given, per worker.',
      'Pay with one tap and the entry lands in the labour head.',
    ],
    chat: [
      { from: 'octo', text: '👷 Jhatikara: 9 baje ki haazri photo bhejein.' },
      { from: 'me', text: '🖼️ Labour photo · 14 log' },
    ],
  },
  {
    id: 'progress',
    icon: 'progress',
    title: 'Daily progress & photos',
    short: 'Work done, labour count and site photos every evening.',
    points: [
      'A 6 PM prompt to each supervisor for the day’s work and two photos.',
      'Subcontractors send work updates; the site engineer verifies them on site.',
      'Everything is dated and kept for client bills and disputes.',
    ],
    chat: [
      { from: 'octo', text: '🏗️ Aaj ka kaam, labour count aur 2 photos bhejein.' },
      { from: 'me', text: '🎤 "2nd floor slab ka shuttering ho gaya, 6 mistri 10 beldar"' },
    ],
  },
  {
    id: 'fraud-shield',
    icon: 'shield',
    title: 'Fraud shield',
    short: 'Reused bill photos, duplicate UTRs and rate spikes are flagged to the owner.',
    points: [
      'The same parchi sent twice is caught, even if it is cropped or re-shot.',
      'Unusual rates for a material are flagged against your own history.',
      'Approve, view both photos, or reverse the entry from the alert itself.',
    ],
    chat: [{ from: 'octo', text: '🔒 Duplicate parchi? Ye photo 3 Dec wali photo jaisi hai (₹3,800).\n[View both] [Approve] [Entry hatao]' }],
  },
  {
    id: 'reports',
    icon: 'chart',
    title: 'Owner summary, RA bills & dashboard',
    short: 'A 7 PM summary on WhatsApp, a client RA bill PDF on request, and a web dashboard.',
    points: [
      'Daily PDF summary: spend by site and head, cash with engineers, pending items.',
      '"Jhatikara client bill bana de" creates a Running Account bill with work done and photos.',
      'A web dashboard with CSV export, opened from a WhatsApp link — no password.',
    ],
    chat: [
      { from: 'me', text: 'Jhatikara client bill bana de' },
      { from: 'octo', text: '🧾 RA Bill #3 · Jhatikara\nPrevious ₹8,40,000 · This bill ₹2,50,000\n📎 RA-3_Jhatikara.pdf' },
    ],
  },
];

export interface Persona {
  slug: string;
  label: string;
  title: string;
  metaTitle: string;
  metaDescription: string;
  h1: string;
  intro: string;
  pains: string[];
  gains: { title: string; text: string }[];
  features: string[];
}

export const PERSONAS: Persona[] = [
  {
    slug: 'builders-and-contractors',
    label: 'Builders & contractors',
    title: 'For builders & contractors',
    metaTitle: 'Site Expense Tracking for Builders & Contractors | OCTO',
    metaDescription:
      'Track site cash, UPI payments, material and labour across all your sites on WhatsApp. Daily owner summary, dealer khata and client RA bills. No app needed.',
    h1: 'Every site’s hisaab on your phone, by 7 PM',
    intro:
      'You run several sites and the money moves through engineers, dealers and labour contractors. OCTO collects every spend from WhatsApp as it happens, so you see where the money went without chasing anyone for a register.',
    pains: [
      'Cash given to engineers but no clear account of how it was spent',
      'Dealer bills that do not match what actually arrived on site',
      'Month-end reconciliation from diaries, photos and memory',
      'No easy way to show the client what was done this fortnight',
    ],
    gains: [
      { title: 'Cash with every engineer, live', text: 'Imprest given, spent and balance per engineer per site, updated from their own messages.' },
      { title: 'Dealer-verified material', text: 'Deliveries count only after the dealer confirms on WhatsApp, so bills match the site.' },
      { title: 'Fraud alerts', text: 'Reused bills, duplicate UTRs and rate spikes come to you with the evidence attached.' },
      { title: 'Client bills in a minute', text: 'A Running Account bill PDF with work done and site photos, ready to forward.' },
    ],
    features: ['site-cash', 'upi', 'material', 'dealer-khata', 'fraud-shield', 'reports'],
  },
  {
    slug: 'site-engineers',
    label: 'Site engineers & supervisors',
    title: 'For site engineers',
    metaTitle: 'Site Engineer Daily Report & Expense App on WhatsApp | OCTO',
    metaDescription:
      'Send expenses, challans, haazri and daily progress as WhatsApp voice notes and photos. OCTO keeps the register, so site engineers spend time on site, not in Excel.',
    h1: 'Bolo, photo bhejo — register OCTO bharega',
    intro:
      'You already use WhatsApp all day. With OCTO you keep doing that: a voice note for an expense, a photo of the challan, a group photo for haazri. OCTO turns them into clean entries and keeps your cash balance straight.',
    pains: [
      'Writing every small spend in a diary, then typing it again for the office',
      'Being asked for the same bill photo three times',
      'Explaining cash balance differences at month end',
      'Daily progress reports that take longer than the work',
    ],
    gains: [
      { title: 'Voice notes in Hindi', text: 'Say it the way you would tell the owner. OCTO understands Hindi, Hinglish and English.' },
      { title: 'Your own passbook', text: 'See cash received, spent and balance any time — no arguments at month end.' },
      { title: 'Progress in one message', text: 'Work done, labour count and two photos when OCTO asks at 6 PM.' },
      { title: 'Indent in one line', text: '"50 bori cement chahiye" goes to the owner for approval and then to the dealer.' },
    ],
    features: ['site-cash', 'material', 'labour', 'progress'],
  },
  {
    slug: 'subcontractors-and-dealers',
    label: 'Subcontractors & dealers',
    title: 'For subcontractors & dealers',
    metaTitle: 'Faster Payments for Subcontractors & Material Dealers | OCTO',
    metaDescription:
      'Subcontractors send work updates and payment requests on WhatsApp; dealers confirm deliveries and see their khata. Faster verification, faster payment.',
    h1: 'Get verified and paid faster, on WhatsApp',
    intro:
      'Plumbers, electricians, tile contractors and material dealers work with the builder through OCTO without installing anything. Work and deliveries are confirmed on site the same day, so payments stop waiting on paperwork.',
    pains: [
      'Payment requests that wait for someone to check the work',
      'Advances that are deducted without a clear statement',
      'Delivered material that is disputed weeks later',
      'Calling the office to ask how much is still due',
    ],
    gains: [
      { title: 'Work verified on site', text: 'Send a photo and the site engineer taps “Verified”. The owner sees it with the request.' },
      { title: 'Clear deductions', text: 'Advances already given are shown with every payout, so the net amount is never a surprise.' },
      { title: 'Confirm deliveries in one tap', text: 'Dealers get a Confirm / Dispute message for every delivery logged against them.' },
      { title: 'Your khata, always', text: 'Type “hisaab” to see billed, paid and due. Dealers can open a shared khata link.' },
    ],
    features: ['material', 'dealer-khata', 'progress'],
  },
];

export interface Faq {
  q: string;
  a: string;
}

export const FAQS: Faq[] = [
  {
    q: 'Do my supervisors need to install an app?',
    a: 'No. OCTO works inside WhatsApp. Your team messages the OCTO number like any other contact; the owner also gets a web dashboard that opens from a WhatsApp link.',
  },
  {
    q: 'Can supervisors send voice notes in Hindi?',
    a: 'Yes. Voice notes in Hindi, Hinglish and English are understood, along with photos of bills, challans and UPI screenshots.',
  },
  {
    q: 'What happens if a bill photo is sent twice?',
    a: 'OCTO compares new bill photos with earlier ones and alerts the owner if one looks reused, with both photos and buttons to approve or reverse the entry.',
  },
  {
    q: 'How does dealer confirmation work?',
    a: 'When a delivery is logged against a dealer, the dealer gets a WhatsApp message to confirm or dispute it. Only confirmed deliveries count in the dealer khata.',
  },
  {
    q: 'Can I see everything on a computer?',
    a: 'Yes. Type “dashboard” to OCTO and you get a secure link to a web dashboard with spend by site, dealer balances, photos and a CSV export.',
  },
  {
    q: 'Does OCTO handle labour attendance and weekly wages?',
    a: 'Yes. OCTO asks each site for a morning haazri photo and works out each worker’s weekly hafta from days present, rate and kharchi already given.',
  },
  {
    q: 'Can OCTO make a bill for my client?',
    a: 'Yes. Ask for a client bill for a site and OCTO creates a Running Account (RA) bill PDF with work done, cost heads, verified material and site photos.',
  },
  {
    q: 'Is my data private?',
    a: 'Each company’s data is kept separate. Supervisors only see their own sites and wallet; dealers only see their own khata. Read our privacy policy for details.',
  },
  {
    q: 'How long does it take to start?',
    a: 'Usually one call. You share your sites and team contacts, and your supervisors can start sending entries the same day.',
  },
];

export interface Post {
  slug: string;
  title: string;
  metaTitle: string;
  description: string;
  date: string;
  readMins: number;
  tags: string[];
  sections: { h: string; p: string[]; list?: string[] }[];
}

export const POSTS: Post[] = [
  {
    slug: 'track-construction-site-expenses-on-whatsapp',
    title: 'How to track construction site expenses on WhatsApp (without another app)',
    metaTitle: 'Track Construction Site Expenses on WhatsApp | OCTO Blog',
    description:
      'A practical system for builders and contractors to record site cash, UPI payments and material on WhatsApp, and close the day’s accounts by evening.',
    date: '2026-12-12',
    readMins: 6,
    tags: ['Site expenses', 'WhatsApp', 'Cash management'],
    sections: [
      {
        h: 'Why site expenses slip through',
        p: [
          'On most Indian construction sites, money moves in small amounts many times a day: cement and sariya top-ups, a tractor of ret, kharchi for labour, a plumber’s advance, tea and diesel. Each one is easy to remember on the day and hard to explain at the end of the month.',
          'The usual tools — a diary, an Excel sheet at the office, photos in a WhatsApp group — each hold part of the picture. Reconciling them takes days, and the questions come when nobody remembers the details.',
        ],
      },
      {
        h: 'Use the channel your team already uses',
        p: [
          'Site engineers and supervisors are on WhatsApp all day. Asking them to install and learn a separate app usually fails quietly: entries are made in bulk at night, or not at all. The most reliable record is the one made in the moment, in the same place people already talk.',
        ],
      },
      {
        h: 'A simple daily routine',
        p: ['Whatever tool you use, the habits that keep site accounts clean are the same:'],
        list: [
          'Record cash handed to each engineer (imprest) the moment it is given.',
          'Log every spend when it happens, with a bill photo when there is one.',
          'Tag every UPI payment with a site and a head (material, labour, equipment, other).',
          'Log material deliveries against the dealer, with the challan photo.',
          'Close the day: total spend per site, cash left with each engineer, anything untagged.',
        ],
      },
      {
        h: 'What to record for each entry',
        p: [
          'An entry is only useful later if it answers four questions: how much, for what, for which site, and paid to whom. A voice note like “Jhatikara, Sharma Hardware ko 4200 cement ke diye” already contains all four. A bill photo usually has three of them; the site can come from the chat or a quick tap.',
        ],
      },
      {
        h: 'Where OCTO fits',
        p: [
          'OCTO is built around exactly this routine. Supervisors send voice notes, bill photos and UPI screenshots to OCTO on WhatsApp; OCTO turns them into entries with the site, head and payee, keeps each engineer’s cash balance, and asks the dealer to confirm deliveries. At 7 PM the owner gets the day’s summary.',
          'If you want to try this on one site first, book a demo and we will set it up with you.',
        ],
      },
    ],
  },
  {
    slug: 'ra-bill-format-for-contractors',
    title: 'RA bill format for contractors: what to include and how to prepare it faster',
    metaTitle: 'RA Bill Format for Contractors: What to Include | OCTO Blog',
    description:
      'What a Running Account (RA) bill should contain, how previous and current claims work, and how to keep the supporting records ready through the month.',
    date: '2026-12-12',
    readMins: 7,
    tags: ['RA bill', 'Client billing', 'Contractors'],
    sections: [
      {
        h: 'What is an RA bill?',
        p: [
          'A Running Account (RA) bill is an interim bill a contractor raises during a project for work completed so far. Instead of waiting for the end of the project, the contractor claims payment at regular intervals — every fortnight, month or milestone — and each bill builds on the previous ones.',
        ],
      },
      {
        h: 'What a good RA bill contains',
        p: ['Formats differ between clients and contracts, but most RA bills carry the same building blocks:'],
        list: [
          'Bill number and period covered (from and to dates).',
          'Project and site details, client and contractor names.',
          'Work done in the period, ideally against the agreed items or milestones.',
          'Previous claim (total of earlier RA bills), current claim and cumulative claim.',
          'Supporting evidence: measurements, material received, and dated site photos.',
          'Deductions agreed in the contract, such as retention or advances adjusted.',
        ],
      },
      {
        h: 'Previous, current and cumulative claims',
        p: [
          'Every RA bill shows three numbers. The previous claim is the total of all earlier RA bills. The current claim is what you are billing for this period. The cumulative claim is the sum of the two, and it should never run ahead of the work actually done. Keeping these consistent from bill to bill avoids most disputes.',
        ],
      },
      {
        h: 'Why RA bills get delayed',
        p: [
          'The bill itself is quick to type. What takes time is collecting the proof: which work was finished on which day, which material was actually received, and photos that show it. When those records are scattered across diaries and phones, the bill waits — and so does the payment.',
        ],
      },
      {
        h: 'Keep the records ready all month',
        p: [
          'The fastest RA bills come from sites that record progress and material every day. With OCTO, supervisors send the day’s work and photos at 6 PM and deliveries are confirmed by dealers as they arrive. When it is time to bill, the owner asks OCTO for the client bill and gets a PDF with the period’s work, cost heads, dealer-verified material, site photos and previous versus current claim.',
          'Always check the generated bill against your contract terms before sending it to the client.',
        ],
      },
    ],
  },
];

export const NAV = [
  { path: '/product', label: 'Product' },
  { path: '/features', label: 'Features' },
  { path: '/enterprise', label: 'Enterprise' },
  { path: '/security', label: 'Security' },
  { path: '/pricing', label: 'Pricing' },
];

export interface Point {
  icon: string;
  title: string;
  text: string;
}

/** Security & data: only what the product does today. */
export const SECURITY: Point[] = [
  {
    icon: 'layers',
    title: 'Each company’s data kept apart',
    text: 'Every entry, photo and contact belongs to one company. No other company can see or search it.',
  },
  {
    icon: 'key',
    title: 'Access by role',
    text: 'Owners see every site. Supervisors see only their own sites and cash. Dealers and subcontractors see only their own deliveries, work and statements.',
  },
  {
    icon: 'history',
    title: 'Nothing is quietly edited',
    text: 'An amount is never changed in place. A correction marks the old entry as reversed, with the time and reason, and writes a new one — so the history is always there.',
  },
  {
    icon: 'shield',
    title: 'Fraud checks on every entry',
    text: 'Reused bill photos, duplicate UPI references and unusual rates are flagged to the owner with the evidence, before money is lost.',
  },
  {
    icon: 'lock',
    title: 'Sign-in without shared passwords',
    text: 'The owner dashboard opens from a link sent to the owner’s own WhatsApp, and the link expires. All traffic is encrypted over HTTPS.',
  },
  { icon: 'server', title: 'Hosted in India', text: 'OCTO’s application servers run on AWS in Mumbai, with a managed cloud database.' },
  {
    icon: 'eye',
    title: 'AI that only reads',
    text: 'Voice notes and photos are read by AI providers only to turn them into entries. Your data is never used for advertising and never sold.',
  },
  {
    icon: 'file',
    title: 'Your data, on request',
    text: 'You can ask to see, correct, export or delete your company’s data, in line with India’s Digital Personal Data Protection Act, 2023.',
  },
];

/** Enterprise: controls for contractors running many sites. */
export const ENTERPRISE: Point[] = [
  {
    icon: 'building',
    title: 'Every site in one view',
    text: 'Spend, cash with engineers, dealer dues and alerts across all your sites, on WhatsApp and the web dashboard.',
  },
  {
    icon: 'chart',
    title: 'Budgets per site',
    text: 'Set a budget for each site and get a WhatsApp alert at 80% and 100%, with budget against spend on the dashboard.',
  },
  {
    icon: 'approve',
    title: 'Approvals before money moves',
    text: 'Material indents, weekly wage sheets and subcontractor payouts wait for the owner’s approval. Supervisors pay only what was approved.',
  },
  {
    icon: 'users',
    title: 'Roles for everyone on site',
    text: 'Owner, supervisor, dealer and subcontractor each get the view and the actions their role needs — on the same WhatsApp number.',
  },
  {
    icon: 'history',
    title: 'A full record of changes',
    text: 'Reversed entries stay in the books with who, when and why. Auditors see what happened, not just the final number.',
  },
  {
    icon: 'download',
    title: 'Reports and exports',
    text: 'A daily PDF summary, client RA bills, shareable dealer khata and CSV export from the dashboard for your accountant.',
  },
  {
    icon: 'phone',
    title: 'Your own WhatsApp number',
    text: 'Run OCTO on your company’s verified WhatsApp Business number, so your team and dealers see your name.',
  },
  {
    icon: 'headset',
    title: 'Set up with you',
    text: 'We add your sites, team and dealers with you, train supervisors on a call in Hindi or English, and stay on hand after launch.',
  },
];
