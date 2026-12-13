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
  categories: Amount[];
  flags: string[];
}

/** GET /dash/overview */
export interface Overview {
  range: DateRange;
  kpis: { spend: number; cash: number; upi: number; imprest: number; cashWithEngineers: number; deliveries: number; disputed: number; manDays: number; progressDays: number; avgPerDay: number };
  sites: OverviewSite[];
  categories: Amount[];
  trend: { day: string; total: number; bySite: Record<string, number> }[];
  attention: { kind: string; text: string; link?: string }[];
}

/** GET /dash/site/:id — one site in full. */
export interface SiteDetail {
  range: DateRange;
  site: { id: string; name: string; supervisors: { name: string; phone: string }[] };
  kpis: { spend: number; cash: number; upi: number; imprest: number; cashWithEngineers: number; deliveries: number; disputed: number; manDays: number; progressDays: number; photos: number };
  categories: Amount[];
  trend: { day: string; total: number }[];
  engineers: { engineer: string; given: number; spent: number; balance: number }[];
  entries: { id: string; at: string; kind: string; mode: string; category: string; item: string; qty?: number | null; unit?: string | null; amount: number; paidTo?: string | null; by: string; mediaId: string | null; flags: string[] }[];
  materials: {
    received: { material: string; unit: string; qty: number; deliveries: number }[];
    deliveries: { id: string; at: string; dealer: string; items: string; challan?: string | null; amount?: number | null; status: string; dispute?: string | null; by: string; mediaId: string | null }[];
    indents: { number: number; at: string; items: string; dealer?: string | null; status: string; by: string }[];
    transfers: { at: string; items: string; from: string; to: string; status: string; direction: 'in' | 'out' }[];
    rentals: { item: string; qty: number; vendor?: string | null; perDay: number; days: number; accrued: number; returned: boolean }[];
  };
  labour: {
    days: { date: string; heads: number; present: string[]; photos: string[]; by: string; located: boolean }[];
    workers: { name: string; kind: string; rate: number; days: number }[];
    trades: { at: string; trade: string; type: string; kind: string; work?: string | null; qty?: number | null; unit?: string | null; amount?: number | null; paid?: number | null; status: string; mediaId: string | null }[];
  };
  progress: { date: string; work: string[]; notes: string[]; mistri?: number | null; beldar?: number | null; other?: number | null; photos: string[]; by: string[] }[];
  raBills: { number: number; from: string; to: string; claim: number; previous: number; mediaId: string | null; at: string }[];
}

/** GET /dash/ledger — one row each. */
export interface LedgerRow {
  id: string;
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
  trades: { at: string; site: string; trade: string; type: string; kind: string; work?: string | null; amount?: number | null; paid?: number | null; status: string }[];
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
