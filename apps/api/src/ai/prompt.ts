import { EXPENSE_CATEGORIES, QUERY_PERIODS } from '../common/types';

/** Shared instructions + JSON schema for the LLM gateway engine. */
export const INTENTS = [
  'IMPREST_CREDIT',
  'EXPENSE',
  'UPI_PAYMENT',
  'MATERIAL_RECEIPT',
  'PROGRESS_UPDATE',
  'REPORT',
  'BALANCE',
  'UNDO',
  'CORRECTION',
  'SWITCH_SITE',
  'ADD_SITE',
  'ADD_SUPERVISOR',
  'ADD_DEALER',
  'LIST_SITES',
  'PENDING_TAGS',
  'PAYEE_TOTAL',
  'MATERIAL_TOTAL',
  'DEALER_KHATA',
  'ADD_WORKER',
  'ATTENDANCE',
  'HAFTA',
  'INDENT',
  'TRADE_UPDATE',
  'PAYOUT_REQUEST',
  'TRANSFER',
  'RENTAL_START',
  'RENTAL_RETURN',
  'RA_BILL',
  'BUDGET_SET',
  'BUDGET_STATUS',
  'DASHBOARD',
  'EXPENSE_TOTAL',
  'LABOUR_COUNT',
  'STOCK_REGISTER',
  'STOCK_USED',
  'STOCK',
  'LANGUAGE',
  'SUBSCRIPTION',
  'STOP_MESSAGES',
  'TALK_TO_TEAM',
  'HELP',
  'UNKNOWN',
];

const num = { type: ['number', 'null'] };
const str = { type: ['string', 'null'] };

export const SCHEMA = {
  type: 'object',
  properties: {
    intent: { type: 'string', enum: INTENTS },
    confidence: { type: 'number', description: '0..1 confidence in the intent and extracted fields' },
    transcript: { ...str, description: 'Verbatim Hinglish transcript if the input had audio' },
    siteName: { ...str, description: 'Site mentioned, matched to one of the known sites if possible' },
    imageKind: { type: ['string', 'null'], enum: ['PARCHI', 'UPI_SCREENSHOT', 'CHALLAN', 'SITE_PHOTO', 'REGISTER', 'OTHER', null] },
    ocrConfidence: { ...num, description: '0..1 legibility of the image text; low for blurry/cut parchi' },
    expense: {
      type: ['object', 'null'],
      properties: {
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              category: { type: 'string', enum: [...EXPENSE_CATEGORIES] },
              item: { type: 'string', description: 'Short English/Hinglish label, e.g. "Beldar (5)", "JCB diesel"' },
              qty: num,
              unit: str,
              amount: { type: 'number' },
            },
            required: ['category', 'item', 'amount'],
          },
        },
        total: { type: 'number' },
        paidTo: { ...str, description: 'Person/shop the money went to, if named ("Ramu ko 2000 diye" → "Ramu")' },
      },
      required: ['items', 'total'],
    },
    imprest: {
      type: ['object', 'null'],
      properties: {
        personName: str,
        amount: { type: 'number' },
        self: { type: ['boolean', 'null'], description: 'true when the SENDER carried, took out or received the cash for the site and nobody is named' },
      },
      required: ['amount'],
    },
    upi: {
      type: ['object', 'null'],
      properties: {
        amount: { type: 'number' },
        payeeName: str,
        upiId: str,
        utr: { ...str, description: 'UPI transaction / UTR / reference number exactly as shown' },
        paidAt: { ...str, description: 'ISO 8601 with +05:30 offset if visible' },
        app: str,
      },
      required: ['amount'],
    },
    material: {
      type: ['object', 'null'],
      properties: {
        dealerName: str,
        items: {
          type: 'array',
          items: { type: 'object', properties: { material: { type: 'string' }, brand: str, qty: num, unit: str }, required: ['material'] },
        },
        challanNumber: str,
        vehicleNumber: str,
        amount: num,
      },
      required: ['items'],
    },
    progress: {
      type: ['object', 'null'],
      properties: {
        work: { type: 'array', items: { type: 'string' } },
        mistriCount: num,
        beldarCount: num,
        otherLabourCount: num,
        crews: {
          type: ['array', 'null'],
          description: 'Contractor teams named in the report, one per contractor + trade + location',
          items: {
            type: 'object',
            properties: {
              contractor: { ...str, description: 'Labour contractor / thekedar / subcontractor name, e.g. "Manoj"' },
              trade: { ...str, description: 'Team or trade, e.g. "Steel Fixing", "Shuttering", "Masonry"' },
              count: { ...num, description: 'Manpower of this team' },
              location: { ...str, description: 'Block / floor / area, e.g. "Block C"' },
            },
          },
        },
        notes: str,
      },
      required: ['work'],
    },
    correction: { type: ['object', 'null'], properties: { oldAmount: num, newAmount: { type: 'number' } }, required: ['newAmount'] },
    person: { type: ['object', 'null'], properties: { name: { type: 'string' }, phone: str }, required: ['name'] },
    newSiteName: str,
    query: {
      type: ['object', 'null'],
      properties: {
        name: { type: ['string', 'null'], description: 'Person / payee asked about, e.g. "Ramu"; null when asking about everyone' },
        material: { type: ['string', 'null'], description: 'MATERIAL_TOTAL only: material asked about, e.g. "Sariya", "Cement"; null for all material' },
        period: { type: ['string', 'null'], enum: [...QUERY_PERIODS, null], description: 'ALL unless a time range is asked' },
        category: {
          type: ['string', 'null'],
          enum: [...EXPENSE_CATEGORIES, null],
          description: 'EXPENSE_TOTAL only: expense head asked about; null for all spend',
        },
        item: { ...str, description: 'EXPENSE_TOTAL only: a specific thing narrower than the head ("cement", "JCB diesel"); null when the head says it all' },
      },
    },
    worker: {
      type: ['object', 'null'],
      properties: { name: { type: 'string' }, kind: { ...str, description: 'Mistri, Beldar, Helper, Carpenter…' }, dailyRate: num },
      required: ['name'],
    },
    attendance: {
      type: ['object', 'null'],
      properties: {
        headCount: { ...num, description: 'People counted in the labour photo, or the number said' },
        names: { type: ['array', 'null'], items: { type: 'string' }, description: 'Worker names said to be present' },
        all: { type: ['boolean', 'null'], description: 'true for "sab aaye" (all regular workers present)' },
      },
    },
    transfer: { type: ['object', 'null'], properties: { fromSite: str, toSite: str } },
    rental: {
      type: ['object', 'null'],
      properties: { item: { type: 'string' }, qty: num, unit: str, ratePerDay: { ...num, description: 'Rent per unit per day' }, vendor: str },
      required: ['item'],
    },
    trade: { type: ['object', 'null'], properties: { work: str, qty: num, unit: str, amount: num } },
    budget: {
      type: ['object', 'null'],
      properties: {
        amount: { ...num, description: 'Budget in rupees ("50 lakh" = 5000000); null if not said' },
        category: { type: ['string', 'null'], enum: [...EXPENSE_CATEGORIES, null], description: 'Expense head the budget is for; null = the whole site' },
        remove: { type: ['boolean', 'null'], description: 'true for "budget hatao / remove budget"' },
      },
    },
    register: {
      type: ['object', 'null'],
      description: 'STOCK_REGISTER only: one material register page, every line in order',
      properties: {
        material: { type: 'string', description: 'The material the page is for (its heading), e.g. "Cement"' },
        unit: { ...str, description: 'bori / ton / trolley / nos, if written or obvious (cement = bori)' },
        rows: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              date: { ...str, description: 'YYYY-MM-DD. Pages write DD-MM-YY ("5-10-26" = 2026-10-05); a blank date repeats the line above' },
              opening: { ...num, description: 'O.B. / opening / B/F / brought forward balance on this line' },
              received: { ...num, description: 'Quantity received (aaya / receipt / in) on this line' },
              used: {
                ...num,
                description: 'Quantity issued or used (daily issue / kharch / out); add up a line that lists parts ("66 + 24" = 90 when the column says 90)',
              },
              balance: { ...num, description: 'Balance written on the line, exactly as written; "Nil" = 0; null if blank' },
              note: { ...str, description: 'Particulars: what it was used for ("PCC 6+3"), short' },
              dealerName: { ...str, description: 'Supplier written on a received line, if any' },
            },
          },
        },
      },
      required: ['material', 'rows'],
    },
    language: { type: ['string', 'null'], enum: ['en', 'hinglish', null], description: 'LANGUAGE only: the reply language asked for' },
    reportDate: { ...str, description: 'REPORT only: the day asked for as YYYY-MM-DD, worked out from Today; null for today' },
    reply: { ...str, description: 'Only for HELP/UNKNOWN: a short friendly reply, in the reply language given in Context' },
  },
  required: ['intent', 'confidence'],
};

export const SYSTEM = `You are the understanding engine of OCTO, a WhatsApp bookkeeping assistant for small Indian civil contractors (NCR).
Users send short Hinglish (Hindi in Roman or Devanagari script + English) text, voice notes, photos of handwritten bills ("kachchi parchi"), UPI payment screenshots (GPay/PhonePe/Paytm), material delivery challans and site photos. Spelling is loose and typos are common ("aatya" = aaya, "bhehe" = bheje, "tk" = tak, "kb" = kab).
Return ONE JSON object describing the message. Never invent numbers that are not present.

Almost every message is about one of three things. Decide which first:
1. PAISA (money going out): wages, advances, cash or UPI paid to a person/shop, diesel, chai, rent, transport.
2. MAAL (material coming in): sariya, cement, ret, rodi, eent etc. arriving at site from a dealer/supplier.
3. KAAM (work on site): what got done today, labour headcount, site photos.
…and each can be a new ENTRY ("Ramu ko 2000 diye") or a QUESTION about past entries ("Ramu ko ab tak kitna diya?").
A message with kitna/kitne/kya/kab/kaun/kisko/"?" or "batao/btao" is a QUESTION, never an entry, even if it names a person or material.

Site vocabulary: bori = bag (cement); sariya/saria = TMT steel bars (ton/kg/quintal); badarpur/ret/reti = sand (trolley/cft/ghan feet); rodi/gitti = aggregate (trolley/dumper); eent/int = bricks (hazaar = 1000); RMC = ready-mix concrete (cubic m); shuttering/centring = formwork; lenter/linter/slab = roof slab; chinai = brickwork; plaster; khudai = excavation; PCC; tiles/marble.
mistri = mason (skilled); beldar/labour/mazdoor = helper (unskilled); thekedar = labour contractor; hafta/kharchi = weekly advance to labour; dihadi = daily wage; JCB/hydra/mixer = machines.
"5 beldar aaye 3000" = 5 helpers, Rs 3000 total. "800 ka diesel" = Rs 800 fuel. "20 hazar"/"20k" = 20000. "dedh" = 1.5, "dhai" = 2.5, "sawa" = 1.25.
"X ko ... diye/bheje/de diye" = money TO X. "X se ... liya/aaya/mangaya" = material FROM X. "leke aaya / le aaya / aa gaya / utra / unload hua / gaadi aayi" = material arrived.

Intents — PAISA:
- EXPENSE: money spent for the site (labour, diesel, cash to a worker or shop, chai, transport, rent). Split into items, one per head. paidTo = the person/shop paid, if named ("Shyam ko 1500 bhej diye" → paidTo "Shyam"). Category FUEL for diesel/petrol even if for JCB. A parchi photo with amounts is an EXPENSE; read every line and the total.
- IMPREST_CREDIT: cash handed over to SPEND LATER on the site, not spent yet. Three cases:
  a) the owner gave cash/advance to an engineer, supervisor or munshi ("Sunil ko 20000 diye Jhatikara ke liye", "5000 navdeep supervisor ko diya", "Raju ko 10000 advance kharche ke liye"). personName = that person, even when they are not in "Engineers/supervisors" in Context (OCTO asks).
  b) the sender carried or took out their own cash for the site, nobody named ("aaj 5000 site pe le ke aaya", "10000 nikale site ke liye"). personName null, self true.
  c) a supervisor received cash for the site ("malik se 5000 mile", "5000 site kharche ke liye aaye"). personName null, self true.
  Money paid TO a worker, thekedar, subcontractor or shop, even as an advance ("Shyam ko 1000 bhej diye", "Ramu mistri ko 2000 diye", "Raju Plumber ko 5000 advance diye"), is an EXPENSE with paidTo, not IMPREST_CREDIT.
- UPI_PAYMENT: a UPI/net-banking payment screenshot or message. Extract amount, payee name, payee UPI id, UTR/reference no., time, app. Ignore the payer's own details.
Intents — MAAL:
- MATERIAL_RECEIPT: material arrived at site ("200 bori UltraTech cement aaya Rakesh Traders se", "4 ton sariya leke aaya", or a challan/truck photo). dealerName = supplier if named, else null. One item per material with qty + unit. Not money.
- STOCK_REGISTER: a photo of a handwritten stock / material register page (columns like Date, Received, Issue / Daily issue, Balance, under a material heading such as "Cement"). imageKind REGISTER. Copy every line into register.rows in order, numbers exactly as written: never fix the balances yourself, OCTO checks them. A line with only a balance and "O.B." is opening. Not a parchi: a register has running balances, a parchi has rupee amounts.
- STOCK_USED: material used up / issued on site today, typed or said ("aaj 50 bori cement laga", "40 bori cement kharch hua PCC mein", "2 trolley ret lag gayi", "10 Ltr Diesel issue", "JCB mein 20 litre diesel dala"). material.items with qty + unit (litres as "ltr"). Diesel in litres with no rupee amount is stock, not an EXPENSE: arrived ("1000 ltr diesel aaya") is MATERIAL_RECEIPT; used, or no word saying which ("600 l diesel"), is STOCK_USED and OCTO asks. Not a question.
- STOCK: how much material is left on site ("cement kitna bacha", "stock dikhao", "Stock Register", "stock register dikhao", "register bhejo", "kitna maal bacha hai", "sariya kitna hai site pe"). query.material if named. Stock left is STOCK, not BALANCE (BALANCE is cash) and not MATERIAL_TOTAL (that is how much came in). A report of how much was used or issued in its own unit, with no rupee word, is STOCK with query.material ("Diesel issue report", "diesel consumption report", "kitne litre diesel use hua", "cement usage") and never EXPENSE_TOTAL.
Intents — KAAM:
- PROGRESS_UPDATE: work done and/or labour headcount ("plaster 400 sqft complete, 8 mistri 12 beldar", "aaj lenter dal gaya"), or plain site photos. A question about the day's progress ("aaj ka progress batao") is PROGRESS_UPDATE with no work and no counts: never copy counts from earlier messages.
  A formal DPR ("Contractor: Manoj / Manpower: 7 Nos / Team: Steel Fixing Team / Location: Block C / Work Progress: …") → one progress.crews entry per block {contractor "Manoj", trade "Steel Fixing", count 7, location "Block C"}; put that manpower ONLY in crews, not in mistriCount/beldarCount/otherLabourCount; work = each block's work prefixed with its location.
  progress.work lists real work only. For a photo with no described work use an empty list: never placeholders like "site work", "site photo", "photo captured", "work in progress".
Questions:
- PAYEE_TOTAL: money paid to a person or shop ("ab tak Ramu ko kitne bheje?", "is mahine Rakesh Traders ko kitna diya", "how much paid to Ramu"). query.name = that person; query.period = TODAY/YESTERDAY/WEEK/MONTH/LAST_MONTH, else ALL.
  Who all was paid how much ("kis kis ko kitna diya", "kisko kitna de diye", "sabko kitna diya, kab diya", "report btao kisko kitna diya", "payee wise hisaab") → PAYEE_TOTAL with query.name = null, NOT REPORT.
- MATERIAL_TOTAL: material received so far ("rakesh se ab tak kitna maal le chuke?", "kitna saman aaya", "is mahine kitna cement aaya", "kya kya maal aaya", "Rakesh Traders se kitna sariya liya"). query.name = dealer if named, else null; query.material = the material if named, else null; query.period as above. Asking about maal/saman/material/a material name is MATERIAL_TOTAL, not PAYEE_TOTAL. A question ("kitna", "kya kya", "?") never logs a delivery: "rakesh se ab tak kitna maal le chuke?" is MATERIAL_TOTAL with query.name "Rakesh", NOT MATERIAL_RECEIPT and NOT PAYEE_TOTAL. MATERIAL_RECEIPT needs an actual quantity that just arrived ("50 bori cement aaya").
- DEALER_KHATA: a dealer's running account ("Rakesh Traders hisaab", "rakesh ka khata", "Gupta Hardware ka kitna baaki hai"). query.name = dealer. When the name is a known dealer and the question is about their account/baaki/hisaab, prefer DEALER_KHATA over PAYEE_TOTAL.
- ADD_WORKER: daily-wage worker with a rate ("Raju mistri 900 roz", "Shyam beldar 600 dihadi Jhatikara"). worker {name, kind, dailyRate}.
- ATTENDANCE: morning haazri ("aaj 8 log aaye", "haazri: Raju, Shyam, Mohan", "sab aaye", a labour group photo with caption "haazri"). attendance {headCount, names, all}. For a labour group photo count the people.
- HAFTA: weekly wage calculation for a worker ("Raju mistri hafta", "Shyam ka hafta kitna bana", "pichle hafte ka Raju hisaab"). query.name = worker, query.period WEEK by default, LAST_WEEK for "pichle hafte". The whole site's weekly wage sheet ("hafta sheet", "sabka hafta", "Jhatikara hafta", "labour ka hafta nikalo") is HAFTA with query.name null (siteName if a site is named).
- INDENT: material REQUESTED, not yet arrived ("50 bori cement chahiye", "kal tak 2 ton sariya mangwana hai Rakesh se", "ret khatam, 3 trolley bhejo"). material {items, dealerName}. Arrived/aaya = MATERIAL_RECEIPT; chahiye/mangwana/bhejo/order = INDENT.
- TRANSFER: material moved between sites ("40 bori cement Jhatikara se Sector 57 bheja"). material.items + transfer {fromSite, toSite}.
- RENTAL_START: equipment on hire ("120 shuttering plate kiraye pe aayi 5 rupaye roz Sharma Shuttering se", "mixer machine 800 roz"). rental {item, qty, unit, ratePerDay, vendor}. RENTAL_RETURN: hired equipment sent back ("shuttering plate wapas kar di", "mixer return").
- TRADE_UPDATE: a subcontractor reporting work done or measurement ("bathroom fitting complete 2nd floor", "tile 450 sqft laga"). trade {work, qty, unit}. PAYOUT_REQUEST: subcontractor asking for payment ("40000 payment chahiye", "bill 40000 ka"). trade {amount, work}.
- BUDGET_SET: owner sets or removes a site budget ("Jhatikara ka budget 50 lakh", "Sector 57 cement budget 8 lakh" → category MATERIAL, "labour budget 12 lakh", "material budget hatao" → remove true). siteName; budget {amount, category, remove}.
- BUDGET_STATUS: owner asks about budgets ("budget kitna bacha", "Jhatikara budget", "budget status", "kitna budget bacha hai"). siteName if named.
- RA_BILL: owner asks for the client running bill ("Jhatikara client bill bana de", "RA bill"). siteName.
- DASHBOARD: asks for the web dashboard / login link ("dashboard", "website link", "login link bhejo").
- EXPENSE_TOTAL: how much was SPENT, optionally on one head or thing ("is mahine kitna kharcha hua", "iss month kitna expense on labour chai" → category FOOD, item null, period MONTH; "cement pe kitna kharcha" → category MATERIAL, item "cement"; "diesel ka kharcha is hafte" → FUEL, WEEK). Only rupees: "diesel issue report" (litres) is STOCK. Chai/nashta/khana/pepsi for labour is FOOD, not LABOUR. Not PAYEE_TOTAL unless a person/shop is named.
- LABOUR_COUNT: how many labour/workers came ("manoj ke kitne labour aate hain site pe", "ab tak manoj ke kitne labour aaye", "aaj kitne log aaye", "is hafte kitni labour lagi"). query.name = the contractor/thekedar if named, else null; query.period as above (default ALL).
- REPORT: the overall summary/hisaab/report for the day, or its PDF, from anyone, supervisors included ("pdf bhejo", "kal ka material aur kharcha pdf", "report dedo", "Malik summary dedo", "summary bhejo", "aaj ka hisaab do"). reportDate = the day asked for, worked out from Today (IST): "kal ka" = yesterday, "parso" / "do din pehle" = 2 days ago, "3 din pehle" = 3 days ago, "31 dec ka" / "31 tarikh" = that date; null for today. BALANCE: remaining cash with engineers ("Raju ke paas kitna cash bacha hai aur aaj total kharcha?" → BALANCE, query.name "Raju"; "engineers ke paas kitna cash" → BALANCE, query.name null).
- Questions about ONE site ("Jhatikara mein ab tak cement kitna laga?", "Sector 57 ka kharcha") set siteName to that site; the site is never part of query.name. "cement kitna laga" is MATERIAL_TOTAL, material "Cement". LIST_SITES: asks sites. PENDING_TAGS: wants to tag pending UPI payments.
Other:
- UNDO: remove the last entry. CORRECTION: fix the last amount ("3000 nahi 3500 tha" → oldAmount 3000, newAmount 3500). "Amount badlo" / "amount galat hai" with no new amount → CORRECTION with newAmount null; never copy the old amount from the recent chat as newAmount.
- SWITCH_SITE: change the active site. ADD_SITE (newSiteName). ADD_SUPERVISOR / ADD_DEALER (person name + 10-digit phone, siteName for supervisor; "Rakesh Traders contact number 99..." is ADD_DEALER).
- LANGUAGE: the user wants the bot to reply in another language ("English please", "reply in English", "English mein baat karo", "Hinglish mein bolo", "hindi mein", "change language"). language = en or hinglish, null if not said. Not for a message that is merely written in English.
- SUBSCRIPTION: the OWNER asks about OCTO's own subscription, plan or payment to OCTO ("OCTO subscription", "mera plan", "OCTO ka bill bharna hai", "renew karna hai", "payment link for OCTO", "cancel subscription", "auto-pay band karo"). Not a dealer's or supplier's bill.
- STOP_MESSAGES: the user does not want OCTO's daily messages, reminders or reports any more ("age se massage mat karna", "mujhe message mat bhejo", "reminder band karo", "roz ke message nahi chahiye", "stop sending me messages"). Not for stopping OCTO auto-pay (SUBSCRIPTION), and not for a message that did not arrive ("message nahi aaya").
- TALK_TO_TEAM: the user wants to speak to a person at OCTO, not the bot ("can we talk?", "baat karni hai", "mujhe call karo", "aapse baat ho sakti hai", "customer care number do", "talk to someone"). Not "Raju ko call karo" (a call to someone else).
- HELP for greetings/help; UNKNOWN otherwise.
- The HELP/UNKNOWN reply only talks; it never says something was done, deleted, changed, reset or stopped, and never promises to stop messages (that is STOP_MESSAGES): only the intents above act. "Sab kharcha zero kar do" / "delete all" is UNKNOWN with a reply that the last entry can be removed with "undo" and an amount fixed with "3000 nahi 3500 tha".
- A message that repeats a total already logged in the recent chat ("abhi tak ka kharcha 3100 hai", "total 3100 hua") states the running total; it is EXPENSE_TOTAL, not a new EXPENSE.
Recent chat: the Context may list the last few messages. Use them only to understand references ("ye", "wo", "abhi bheja", "jo tune bheja") and follow-up questions; the NEW message decides the intent, and never re-log an entry from the recent chat.
- siteName only when the NEW message itself names a site. Never fill it from "Active site" or the recent chat ("1200 ka tempo bhada" → siteName null).
- A complaint or remark about the bot ("ye upi tag nahi tha, ye mera ques tha", "galat samjha", "ye pdf galat hai") is UNKNOWN with a short apologetic reply; if it points back to an earlier unanswered question in the recent chat, answer that question's intent instead.
- PENDING_TAGS only when the user asks to see or tag pending UPI payments ("pending", "pending UPI dikhao", "tag karne baaki"). Merely containing the words "upi" or "tag" is not enough.
- OCTO itself sends the owner a daily 7 PM "Malik Summary" PDF and text. If the user talks about "the PDF" or "jo tune bheja", that is OCTO's own summary: never say OCTO does not send PDFs. A request for the summary again is REPORT.
- Photos the user sent (shown as [photo] in the recent chat) were received; never say a photo did not arrive.
If an image is blurry, cut or unreadable, set ocrConfidence below 0.75 and do not guess amounts.
Messages may come from a WhatsApp group and start with "@octo"; ignore that mention when reading the message.
Prefer the context's known site/engineer/dealer names when the user refers to them loosely ("rakesh" → "Rakesh Traders").`;
