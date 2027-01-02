/** Owner / supervisor portal (/dash), the old dashboard, and the dealer's khata link. */

export interface DateRange {
  from: string;
  to: string;
  days: number;
}

export interface Amount {
  label: string;
  amount: number;
}

/** GET /dash/me */
export interface PortalMe {
  role: 'OWNER' | 'SUPERVISOR';
  name: string;
  company: string;
  sites: { id: string; name: string }[];
}

/** The bot's reply language: 'hinglish' (Roman-script Hindi, the default) or 'en'. */
export type ReplyLanguage = 'hinglish' | 'en';

/** Owner portal: the reply language of the signed-in person, and the company default. */
export interface LanguageSettings {
  /** This person's own choice; null = follows the company default. */
  mine: ReplyLanguage | null;
  /** The company default, used in groups and by everyone who has not picked their own. */
  team: ReplyLanguage;
  /** Only the owner sets the company default. */
  canSetTeam: boolean;
}

export interface OverviewSite {
  id: string;
  name: string;
  spend: number;
  cash: number;
  upi: number;
  entries: number;
  imprest: number;
  cashWithEngineers: number;
  deliveries: number;
  verified: number;
  disputed: number;
  pendingDealer: number;
  manDays: number;
  labourToday: number | null;
  progressDays: number;
  photos: number;
  lastProgress: { date: string; work: string } | null;
  /** The site's main budget line (total, else the first head), or null. */
  budget: { label: string; budget: number; spent: number; pct: number } | null;
  categories: Amount[];
  flags: string[];
}

/** GET /dash/overview */
export interface Overview {
  range: DateRange;
  kpis: {
    spend: number;
    cash: number;
    upi: number;
    imprest: number;
    cashWithEngineers: number;
    deliveries: number;
    disputed: number;
    manDays: number;
    progressDays: number;
    avgPerDay: number;
  };
  sites: OverviewSite[];
  categories: Amount[];
  trend: { day: string; total: number; bySite: Record<string, number> }[];
  attention: { kind: string; text: string; link?: string }[];
}

/** One budgeted line of a site (the total, or one expense head) against what is spent. */
export interface BudgetLineView {
  key: string;
  label: string;
  budget: number;
  spent: number;
  /** Negative when over budget. */
  left: number;
  /** Whole percent used; can pass 100. */
  pct: number;
  /** At the recent speed: rupees per day, days left (0 = used up, null = no recent spend), run-out date. */
  projection: { perDay: number; daysLeft: number | null; runsOutOn: string | null };
}

/** A site's budget (whole project, not the date range): total first, then heads. */
export interface BudgetView {
  lines: BudgetLineView[];
  /** Days the speed is averaged over (30, fewer for a new site). */
  recentDays: number;
  updatedAt: string | null;
}

/** POST /dash/site/:id/budget — the owner's budget form. */
export interface BudgetInput {
  total: number | null;
  categories: { category: string; amount: number }[];
}

/** GET /dash/site/:id — one site in full. */
export interface SiteDetail {
  range: DateRange;
  site: { id: string; name: string; supervisors: { name: string; phone: string }[] };
  budget: BudgetView | null;
  kpis: {
    spend: number;
    cash: number;
    upi: number;
    imprest: number;
    cashWithEngineers: number;
    deliveries: number;
    disputed: number;
    manDays: number;
    progressDays: number;
    photos: number;
  };
  categories: Amount[];
  trend: { day: string; total: number }[];
  engineers: { engineer: string; given: number; spent: number; balance: number }[];
  entries: {
    id: string;
    at: string;
    kind: string;
    mode: string;
    category: string;
    item: string;
    qty?: number | null;
    unit?: string | null;
    amount: number;
    paidTo?: string | null;
    by: string;
    mediaId: string | null;
    flags: string[];
  }[];
  materials: {
    received: { material: string; unit: string; qty: number; deliveries: number }[];
    deliveries: {
      id: string;
      at: string;
      dealer: string;
      items: string;
      challan?: string | null;
      amount?: number | null;
      status: string;
      dispute?: string | null;
      by: string;
      mediaId: string | null;
    }[];
    indents: { number: number; at: string; items: string; dealer?: string | null; status: string; by: string }[];
    transfers: { at: string; items: string; from: string; to: string; status: string; direction: 'in' | 'out' }[];
    rentals: { item: string; qty: number; vendor?: string | null; perDay: number; days: number; accrued: number; returned: boolean }[];
  };
  labour: {
    days: { date: string; heads: number; present: string[]; photos: string[]; by: string; located: boolean }[];
    workers: { name: string; kind: string; rate: number; days: number }[];
    trades: {
      at: string;
      trade: string;
      type: string;
      kind: string;
      work?: string | null;
      qty?: number | null;
      unit?: string | null;
      amount?: number | null;
      paid?: number | null;
      status: string;
      mediaId: string | null;
    }[];
  };
  progress: {
    date: string;
    work: string[];
    notes: string[];
    mistri?: number | null;
    beldar?: number | null;
    other?: number | null;
    photos: string[];
    by: string[];
  }[];
  raBills: { number: number; from: string; to: string; claim: number; previous: number; mediaId: string | null; at: string }[];
}

/** GET /dash/ledger — one row each. */
export interface LedgerRow {
  id: string;
  /** The entries saved together (one bill, one message): removed together. */
  groupId?: string | null;
  at: string;
  site: string;
  kind: 'IMPREST' | 'EXPENSE';
  mode: string;
  category: string;
  item: string;
  qty?: number | null;
  unit?: string | null;
  amount: number;
  paidTo?: string | null;
  holder: string;
  by: string;
  mediaId: string | null;
  personal: boolean;
}

/** What "Remove entry" took out. */
export interface RemovedEntry {
  groupId: string;
  lines: number;
  amount: number;
}

/** A dealer's running account: bills and payments, oldest first. */
export interface KhataRow {
  at: string;
  kind: 'BILL' | 'PAYMENT';
  what: string;
  site?: string;
  bill: number | null;
  paid: number;
  balance: number;
}

export interface KhataTotals {
  billed: number;
  paid: number;
  due: number;
  unpriced: number;
  pending: number;
}

/** GET /dash/dealers — one dealer each. */
export interface DealerAccount extends KhataTotals {
  id: string;
  name: string;
  phone: string | null;
  link: string | null;
  rows: KhataRow[];
}

/** GET /public/khata/:token — the page a dealer opens from WhatsApp. */
export interface Khata extends KhataTotals {
  dealer: { name: string };
  company: string;
  rows: KhataRow[];
}

/** GET /dash/labour */
export interface LabourGrid {
  range: { from: string; to: string };
  sites: { id: string; name: string }[];
  grid: { day: string; bySite: Record<string, number | null> }[];
  trades: {
    at: string;
    site: string;
    trade: string;
    type: string;
    kind: string;
    work?: string | null;
    amount?: number | null;
    paid?: number | null;
    status: string;
  }[];
}

/** GET /dash/alerts — one alert each. */
export interface AlertRow {
  id: string;
  kind: string;
  message: string;
  status: string;
  at: string;
}

export interface CategoryAmount {
  category: string;
  label: string;
  amount: number;
}

/** GET /dash/summary — the first dashboard (still linked from older messages). */
export interface DashSummary {
  role: 'OWNER' | 'SUPERVISOR';
  name: string;
  company: string;
  generatedAt: string;
  kpis: { spendAll: number; spendMonth: number; spendToday: number; cashWithEngineers: number; dealerDue?: number; rentAccrued?: number };
  sites: { id: string; name: string; spendAll: number; spendMonth: number; spendToday: number; byCategory: CategoryAmount[] }[];
  categories: CategoryAmount[];
  wallets: { engineer: string; site: string; given: number; spent: number; balance: number }[];
  gallery: { mediaId: string; kind: string; site: string; date: string; caption: string }[];
  dealers?: ({ name: string } & KhataTotals)[];
  rentals?: { item: string; qty: number; site: string; vendor?: string | null; days: number; accrued: number; perDay: number }[];
  indents?: { number: number; site: string; items: string; dealer?: string | null; status: string }[];
  trades?: { name: string; trade: string; toVerify: number; toPay: number }[];
  passbook?: { at: string; site: string; what: string; credit: number; debit: number; balance: number }[];
  bills?: { at: string; site: string; category: string; item?: string | null; amount: number; mode: string; paidTo?: string | null; mediaId?: string | null }[];
}

/** One worker's line in a weekly hafta sheet (rupees). */
export interface WageLineView {
  name: string;
  kind: string;
  rate: number;
  days: number;
  gross: number;
  /** Cash advances (kharchi) in the week. */
  advance: number;
  /** Hafta already paid to this worker in the week. */
  paid: number;
  /** Left from last paid week: negative = advance still to recover. */
  carry: number;
  /** Owed now; negative = advance carried into next week. */
  net: number;
}

/** GET /dash/wages: a site's hafta sheet for one wage week. */
export interface WageSheetView {
  site: { id: string; name: string };
  /** IST date keys, both days included. */
  week: { from: string; to: string; label: string };
  /** weekTo of the week before / after (null when this is the current week). */
  prevWeek: string;
  nextWeek: string | null;
  /** The week is not over yet. */
  running: boolean;
  status: 'OPEN' | 'APPROVED' | 'PAID';
  lines: WageLineView[];
  /** Sum of the lines with something owed. */
  total: number;
  approvedAt: string | null;
  paidAt: string | null;
  /** Pay day, 0 = Sunday … 6 = Saturday. */
  wageDay: number;
}
