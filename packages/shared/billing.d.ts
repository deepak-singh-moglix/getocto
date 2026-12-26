/* Subscriptions, coupons and payments (Razorpay). Prices are whole rupees before GST; payments are what was charged. */

/** trialing: inside the free trial · active: paying · past_due: a charge failed or the trial/free period ended unpaid ·
 *  cancelled: no more charges (access until the paid period ends) · free: no charge (coupon or the OCTO team). */
export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'cancelled' | 'free';
/** full: everything works · read_only: the bot answers questions and reports but takes no new entries. */
export type BillingAccess = 'full' | 'read_only';
export type CouponKind = 'percent' | 'flat';
/** once: the first month · months: `durationMonths` months · forever: every month. */
export type CouponDuration = 'once' | 'months' | 'forever';

/** Who an invoice is from or to. */
export interface InvoicePartyView {
  name: string;
  gstin: string | null;
  address: string | null;
}

/** One person a PDF (invoice, owner summary) was sent to on WhatsApp, and whether they opened it. */
export interface InvoiceShareRow {
  kind: 'invoice' | 'report';
  /** "Invoice OCTO/2026-27/0001", "Malik Summary · 25 Dec 2026". */
  title: string;
  id: string;
  name: string;
  phone: string;
  sharedAt: string;
  /** Times opened (link-preview bots are not counted). */
  opens: number;
  firstOpenedAt: string | null;
  lastOpenedAt: string | null;
}

export interface InvoiceShareInput {
  name: string;
  phone: string;
}

export interface PlanView {
  id: string;
  name: string;
  /** Monthly price before GST. */
  amount: number;
  gstPercent: number;
  trialDays: number;
  graceDays: number;
  /** OCTO's details on invoices. */
  seller: InvoicePartyView;
  updatedAt: string | null;
}

export interface BillingPaymentRow {
  id: string;
  amount: number;
  /** The GST part of `amount`. */
  gst: number;
  status: 'captured' | 'failed' | 'refunded';
  /** Set once the invoice is issued (captured payments). */
  invoiceNumber: string | null;
  /** Who the invoice was sent to, newest first. */
  shares: InvoiceShareRow[];
  method: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  failureReason: string | null;
  razorpayPaymentId: string;
  createdAt: string;
}

/** The owner portal billing page. */
export interface BillingView {
  status: SubscriptionStatus;
  access: BillingAccess;
  /** One line saying what the status means for the owner ("Trial ends 8 Jan"). */
  headline: string;
  planName: string;
  /** The plan's price today. */
  listPrice: number;
  /** This company's monthly price before GST (after its coupon). */
  amount: number;
  gstPercent: number;
  /** GST on `amount`. */
  gst: number;
  /** What is charged each month: amount + gst. */
  total: number;
  coupon: { code: string; note: string } | null;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  graceEndsAt: string | null;
  /** Razorpay's page to start or fix the auto-pay; null until a subscription is created. */
  payUrl: string | null;
  /** The same auto-pay set up in Razorpay Checkout on this page (so the owner stays on OCTO); null with payUrl. */
  checkout: { key: string; subscriptionId: string } | null;
  /** The owner can start (or restart) auto-pay now. */
  canSubscribe: boolean;
  /** Razorpay keys are set on this server. */
  paymentsEnabled: boolean;
  /** Auto-pay is on and the owner may stop it. */
  canCancel: boolean;
  /** Who invoices are made out to. */
  details: InvoicePartyView;
  payments: BillingPaymentRow[];
}

export interface CouponRow {
  id: string;
  code: string;
  kind: CouponKind;
  value: number;
  duration: CouponDuration;
  durationMonths: number | null;
  expiresAt: string | null;
  maxRedemptions: number | null;
  redeemed: number;
  /** Only these companies may use it; empty = anyone with the code. */
  companies: { id: string; name: string }[];
  active: boolean;
  note: string;
  /** "100% off for 3 months". */
  label: string;
  createdAt: string;
}

export interface CouponInput {
  code: string;
  kind: CouponKind;
  value: number;
  duration: CouponDuration;
  durationMonths?: number | null;
  expiresAt?: string | null;
  maxRedemptions?: number | null;
  companyIds?: string[];
  note?: string;
}

export interface PlanInput {
  name?: string;
  amount?: number;
  gstPercent?: number;
  trialDays?: number;
  graceDays?: number;
  seller?: Partial<InvoicePartyView>;
}

export interface CompanyBillingRow {
  companyId: string;
  name: string;
  status: SubscriptionStatus;
  access: BillingAccess;
  amount: number;
  couponCode: string | null;
  /** Trial end, paid-until or free-until, whichever applies. */
  until: string | null;
  lastPaymentAt: string | null;
  paidTotal: number;
  /** Invoices sent on WhatsApp, and how many of those were opened. */
  sharesSent: number;
  sharesOpened: number;
}

/** The admin billing page. */
export interface AdminBilling {
  plan: PlanView;
  paymentsEnabled: boolean;
  coupons: CouponRow[];
  companies: CompanyBillingRow[];
}

/** The billing card on an admin customer page. */
export interface CustomerBilling {
  billing: BillingView;
  freeReason: string | null;
  razorpaySubscriptionId: string | null;
  razorpayStatus: string | null;
}

/** What the OCTO team does to one company's subscription. */
export type CustomerBillingAction =
  { action: 'coupon'; code: string } | { action: 'free'; months?: number | null; reason?: string } | { action: 'require_payment' } | { action: 'cancel' };
