export type Role = 'OWNER' | 'SUPERVISOR';

export const EXPENSE_CATEGORIES = ['LABOUR', 'MATERIAL', 'FUEL', 'EQUIPMENT', 'TRANSPORT', 'FOOD', 'PETTY', 'OTHER', 'PERSONAL'] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const CATEGORY_LABEL: Record<ExpenseCategory, string> = {
  LABOUR: 'Labour',
  MATERIAL: 'Material',
  FUEL: 'Fuel',
  EQUIPMENT: 'Equipment/Machine',
  TRANSPORT: 'Transport',
  FOOD: 'Food/Chai',
  PETTY: 'Petty',
  OTHER: 'Other',
  PERSONAL: 'Personal',
};

export const QUERY_PERIODS = ['ALL', 'TODAY', 'YESTERDAY', 'WEEK', 'LAST_WEEK', 'MONTH', 'LAST_MONTH'] as const;
export type QueryPeriod = (typeof QUERY_PERIODS)[number];

/** One contractor's team on a day's progress report. */
export interface Crew {
  contractor?: string | null;
  trade?: string | null;
  count?: number | null;
  location?: string | null;
}

export type ImageKind = 'PARCHI' | 'UPI_SCREENSHOT' | 'CHALLAN' | 'SITE_PHOTO' | 'REGISTER' | 'OTHER';

export type Intent =
  | 'IMPREST_CREDIT'
  | 'EXPENSE'
  | 'UPI_PAYMENT'
  | 'MATERIAL_RECEIPT'
  | 'PROGRESS_UPDATE'
  | 'REPORT'
  | 'BALANCE'
  | 'UNDO'
  | 'CORRECTION'
  | 'SWITCH_SITE'
  | 'ADD_SITE'
  | 'ADD_SUPERVISOR'
  | 'ADD_DEALER'
  | 'LIST_SITES'
  | 'PENDING_TAGS'
  | 'PAYEE_TOTAL'
  | 'MATERIAL_TOTAL'
  | 'DEALER_KHATA'
  | 'ADD_WORKER'
  | 'ATTENDANCE'
  | 'HAFTA'
  | 'INDENT'
  | 'TRADE_UPDATE'
  | 'PAYOUT_REQUEST'
  | 'TRANSFER'
  | 'RENTAL_START'
  | 'RENTAL_RETURN'
  | 'RA_BILL'
  | 'BUDGET_SET'
  | 'BUDGET_STATUS'
  | 'DASHBOARD'
  | 'EXPENSE_TOTAL'
  | 'LABOUR_COUNT'
  | 'STOCK_REGISTER'
  | 'STOCK_USED'
  | 'STOCK'
  | 'LANGUAGE'
  | 'SUBSCRIPTION'
  | 'STOP_MESSAGES'
  | 'TALK_TO_TEAM'
  | 'HELP'
  | 'UNKNOWN';

export interface ExpenseItem {
  category: ExpenseCategory;
  item: string;
  qty?: number | null;
  unit?: string | null;
  amount: number;
  /** Overrides the group's paidTo for this line (one wage payment per worker in a hafta sheet). */
  paidTo?: string | null;
}

export interface MaterialItem {
  material: string;
  brand?: string | null;
  qty?: number | null;
  unit?: string | null;
}

/** One line of a stock register page (date as YYYY-MM-DD). */
export interface RegisterLine {
  date?: string | null;
  opening?: number | null;
  received?: number | null;
  used?: number | null;
  balance?: number | null;
  note?: string | null;
  dealerName?: string | null;
}

/** Channel-agnostic structured reading of one inbound message, produced by the AI layer. */
export interface Interpretation {
  intent: Intent;
  confidence: number;
  transcript?: string | null;
  siteName?: string | null;
  imageKind?: ImageKind | null;
  /** 0..1 — how legible the parchi/screenshot/challan was. */
  ocrConfidence?: number | null;
  expense?: { items: ExpenseItem[]; total: number; paidTo?: string | null } | null;
  imprest?: { personName?: string | null; amount: number; self?: boolean | null } | null;
  upi?: {
    amount: number;
    payeeName?: string | null;
    upiId?: string | null;
    utr?: string | null;
    paidAt?: string | null;
    app?: string | null;
  } | null;
  material?: {
    dealerName?: string | null;
    items: MaterialItem[];
    challanNumber?: string | null;
    vehicleNumber?: string | null;
    amount?: number | null;
  } | null;
  progress?: {
    work: string[];
    mistriCount?: number | null;
    beldarCount?: number | null;
    otherLabourCount?: number | null;
    /** DPR blocks: "Contractor: Manoj · Team: Steel Fixing · Manpower: 7 · Location: Block C". */
    crews?: Crew[] | null;
    notes?: string | null;
  } | null;
  correction?: { oldAmount?: number | null; newAmount: number } | null;
  person?: { name: string; phone?: string | null } | null;
  newSiteName?: string | null;
  /** PAYEE_TOTAL: "how much have we paid <name> (in <period>)". */
  /** name null = everyone ("kis kis ko kitna diya"). */
  /** EXPENSE_TOTAL: category / item narrow a spend question ("labour chai" → FOOD). */
  query?: { name: string | null; period?: QueryPeriod | null; material?: string | null; category?: ExpenseCategory | null; item?: string | null } | null;
  /** LANGUAGE: the reply language asked for ("English mein baat karo" → en); null = ask which. */
  language?: 'en' | 'hinglish' | null;
  /** REPORT: the day asked for (YYYY-MM-DD), null for today. */
  reportDate?: string | null;
  /** ADD_WORKER: "Raju mistri 900 roz". */
  worker?: { name: string; kind?: string | null; dailyRate?: number | null } | null;
  /** ATTENDANCE: labour photo head count and/or names present. */
  attendance?: { headCount?: number | null; names?: string[] | null; all?: boolean | null } | null;
  /** TRANSFER: material moved between sites (items in `material`). */
  transfer?: { fromSite?: string | null; toSite?: string | null } | null;
  /** RENTAL_START / RENTAL_RETURN: shuttering plates, props, mixer… on hire. */
  /** BUDGET_SET: amount for the site (category null = total); remove = take the line off. */
  budget?: { amount: number | null; category: ExpenseCategory | null; remove?: boolean | null } | null;
  rental?: { item: string; qty?: number | null; unit?: string | null; ratePerDay?: number | null; vendor?: string | null } | null;
  /** TRADE_UPDATE / PAYOUT_REQUEST from a subcontractor. */
  trade?: { work?: string | null; qty?: number | null; unit?: string | null; amount?: number | null } | null;
  /** STOCK_REGISTER: a photographed (or typed) stock register page for one material. */
  register?: { material: string; unit?: string | null; rows: RegisterLine[] } | null;
  reply?: string | null;
  /** Which engine produced this (llm:<model> | heuristic). */
  engine?: string;
}
