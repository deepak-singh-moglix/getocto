import { Schema } from 'mongoose';
import { Id, ObjectId, ts } from './common';

/*
 * Paid subscriptions (Razorpay), coupons and payments. Prices are whole rupees before GST;
 * payments are what was charged (GST included). Razorpay gets paise. Plan, Coupon and BillingEvent are platform data (no companyId).
 */

export const SUBSCRIPTION_STATUSES = ['trialing', 'active', 'past_due', 'cancelled', 'free'] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];
export const COUPON_KINDS = ['percent', 'flat'] as const;
export type CouponKind = (typeof COUPON_KINDS)[number];
export const COUPON_DURATIONS = ['once', 'months', 'forever'] as const;
export type CouponDuration = (typeof COUPON_DURATIONS)[number];

/** Who an invoice is from or to. GSTIN optional for a customer (unregistered buyer). */
export interface InvoiceParty {
  name: string;
  gstin?: string | null;
  address?: string | null;
}
const InvoicePartySchema = new Schema<InvoiceParty>(
  { name: { type: String, default: '' }, gstin: { type: String, default: null }, address: { type: String, default: null } },
  { _id: false },
);

/** A price OCTO sells at. One today ('standard'); more can be added by code. */
export interface Plan {
  _id: Id;
  code: string;
  name: string;
  /** Monthly price in rupees, before GST (GST is added on top). */
  amount: number;
  gstPercent: number;
  trialDays: number;
  /** Days a company keeps full access after a failed charge or an unpaid trial. */
  graceDays: number;
  /** Companies created before this keep OCTO free until the team decides (launch of billing). */
  launchedAt: Date;
  /** Razorpay plans are fixed-price, so each amount charged has its own (made when first needed). */
  razorpayPlans: { amount: number; planId: string }[];
  /** OCTO's details printed on invoices (set in the admin console). */
  seller?: InvoiceParty | null;
  /** Last invoice number used per financial year ("2026-27": 41). */
  invoiceSeq?: Record<string, number>;
  createdAt: Date;
  updatedAt: Date;
}
export const PlanSchema = new Schema<Plan>(
  {
    code: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    amount: { type: Number, required: true, min: 0 },
    gstPercent: { type: Number, default: 18, min: 0 },
    trialDays: { type: Number, default: 21, min: 0 },
    graceDays: { type: Number, default: 7, min: 0 },
    launchedAt: { type: Date, required: true },
    razorpayPlans: { type: [{ amount: Number, planId: String, _id: false }], default: [] },
    seller: { type: InvoicePartySchema, default: null },
    invoiceSeq: { type: Schema.Types.Mixed, default: {} },
  },
  ts,
);

/** One per company: what it pays and how far it has paid. */
export interface Subscription {
  _id: Id;
  companyId: Id;
  planId: Id;
  status: SubscriptionStatus;
  /** Rupees a month this company pays (its list price less its coupon). */
  amount: number;
  /** The plan's price when the company first set up auto-pay; kept when OCTO's price changes. null = today's price. */
  listPrice?: number | null;
  couponId?: Id | null;
  /** A coupon for some months: how many discounted charges are left (null = no limit). */
  discountMonthsLeft?: number | null;
  trialEndsAt?: Date | null;
  /** Paid (or free) until. null with status free = free for good. */
  currentPeriodStart?: Date | null;
  currentPeriodEnd?: Date | null;
  /** Full access until then while past_due; read-only after. */
  graceEndsAt?: Date | null;
  freeReason?: string | null;
  razorpaySubscriptionId?: string | null;
  razorpayStatus?: string | null;
  /** Razorpay's page where the owner sets up auto-pay. */
  shortUrl?: string | null;
  /** Who the company's invoices are made out to (defaults to the company name). */
  billingDetails?: InvoiceParty | null;
  /** Last reminder sent on WhatsApp ("grace-2026-12-25-am"), so each goes once per run. */
  lastReminder?: string | null;
  createdAt: Date;
  updatedAt: Date;
}
export const SubscriptionSchema = new Schema<Subscription>(
  {
    companyId: { type: ObjectId, required: true, unique: true },
    planId: { type: ObjectId, required: true },
    status: { type: String, enum: SUBSCRIPTION_STATUSES, required: true },
    amount: { type: Number, required: true, min: 0 },
    listPrice: { type: Number, default: null },
    couponId: { type: ObjectId, default: null },
    discountMonthsLeft: { type: Number, default: null },
    trialEndsAt: { type: Date, default: null },
    currentPeriodStart: { type: Date, default: null },
    currentPeriodEnd: { type: Date, default: null },
    graceEndsAt: { type: Date, default: null },
    freeReason: { type: String, default: null },
    razorpaySubscriptionId: { type: String, default: null, index: true },
    razorpayStatus: { type: String, default: null },
    shortUrl: { type: String, default: null },
    lastReminder: { type: String, default: null },
    billingDetails: { type: InvoicePartySchema, default: null },
  },
  ts,
);

export interface Coupon {
  _id: Id;
  /** Upper-case, what the owner types. */
  code: string;
  kind: CouponKind;
  /** percent: 1–100 · flat: rupees off each month. */
  value: number;
  duration: CouponDuration;
  durationMonths?: number | null;
  expiresAt?: Date | null;
  maxRedemptions?: number | null;
  redeemed: number;
  /** Only these companies may use it; empty = anyone with the code. */
  companyIds: Id[];
  active: boolean;
  note: string;
  createdAt: Date;
}
export const CouponSchema = new Schema<Coupon>(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    kind: { type: String, enum: COUPON_KINDS, required: true },
    value: { type: Number, required: true, min: 0 },
    duration: { type: String, enum: COUPON_DURATIONS, required: true },
    durationMonths: { type: Number, default: null },
    expiresAt: { type: Date, default: null },
    maxRedemptions: { type: Number, default: null },
    redeemed: { type: Number, default: 0 },
    companyIds: { type: [ObjectId], default: [] },
    active: { type: Boolean, default: true },
    note: { type: String, default: '' },
  },
  ts,
);

/** A company used a coupon (once per company per coupon). */
export interface CouponRedemption {
  _id: Id;
  companyId: Id;
  couponId: Id;
  /** Rupees off each month at the time. */
  amountOff: number;
  createdAt: Date;
}
export const CouponRedemptionSchema = new Schema<CouponRedemption>(
  {
    companyId: { type: ObjectId, required: true },
    couponId: { type: ObjectId, required: true },
    amountOff: { type: Number, required: true },
  },
  ts,
);
CouponRedemptionSchema.index({ companyId: 1, couponId: 1 }, { unique: true });

/** A tax invoice, fixed when issued: later changes to names or GST rates do not alter it. */
export interface Invoice {
  /** "OCTO/2026-27/0001". */
  number: string;
  issuedAt: Date;
  seller: InvoiceParty;
  buyer: InvoiceParty;
  /** The price before GST. */
  taxable: number;
  gstPercent: number;
  /** Same state: CGST + SGST; otherwise IGST. */
  cgst: number;
  sgst: number;
  igst: number;
  total: number;
}
const InvoiceSchema = new Schema<Invoice>(
  {
    number: { type: String, required: true },
    issuedAt: { type: Date, required: true },
    seller: { type: InvoicePartySchema, required: true },
    buyer: { type: InvoicePartySchema, required: true },
    taxable: Number,
    gstPercent: Number,
    cgst: Number,
    sgst: Number,
    igst: Number,
    total: Number,
  },
  { _id: false },
);

export interface BillingPayment {
  _id: Id;
  companyId: Id;
  subscriptionId: Id;
  razorpayPaymentId: string;
  razorpayInvoiceId?: string | null;
  amount: number;
  gst: number;
  status: 'captured' | 'failed' | 'refunded';
  method?: string | null;
  periodStart?: Date | null;
  periodEnd?: Date | null;
  failureReason?: string | null;
  /** Issued for a captured payment. */
  invoice?: Invoice | null;
  createdAt: Date;
}
export const BillingPaymentSchema = new Schema<BillingPayment>(
  {
    companyId: { type: ObjectId, required: true, index: true },
    subscriptionId: { type: ObjectId, required: true },
    razorpayPaymentId: { type: String, required: true, unique: true },
    razorpayInvoiceId: { type: String, default: null },
    amount: { type: Number, required: true },
    gst: { type: Number, default: 0 },
    status: { type: String, enum: ['captured', 'failed', 'refunded'], required: true },
    method: { type: String, default: null },
    periodStart: { type: Date, default: null },
    periodEnd: { type: Date, default: null },
    failureReason: { type: String, default: null },
    invoice: { type: InvoiceSchema, default: null },
  },
  ts,
);

/** Razorpay webhook events already handled (Razorpay retries, so each is applied once). */
export interface BillingEvent {
  _id: Id;
  eventId: string;
  type: string;
  razorpaySubscriptionId?: string | null;
  createdAt: Date;
}
export const BillingEventSchema = new Schema<BillingEvent>(
  {
    eventId: { type: String, required: true, unique: true },
    type: { type: String, required: true },
    razorpaySubscriptionId: { type: String, default: null },
  },
  ts,
);

/** An invoice sent to one person on WhatsApp: their own link, so each open is counted for them. */
export interface InvoiceShare {
  _id: Id;
  companyId: Id;
  paymentId: Id;
  /** The secret in the link (/api/billing/i/<token>). */
  token: string;
  name: string;
  phone: string;
  /** "owner:<userId>" or "admin:<username>". */
  sharedBy: string;
  /** Times the PDF was opened by a person (link-preview bots are not counted). */
  opens: number;
  firstOpenedAt?: Date | null;
  lastOpenedAt?: Date | null;
  createdAt: Date;
}
export const InvoiceShareSchema = new Schema<InvoiceShare>(
  {
    companyId: { type: ObjectId, required: true },
    paymentId: { type: ObjectId, required: true },
    token: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    phone: { type: String, required: true },
    sharedBy: { type: String, required: true },
    opens: { type: Number, default: 0 },
    firstOpenedAt: { type: Date, default: null },
    lastOpenedAt: { type: Date, default: null },
  },
  ts,
);
InvoiceShareSchema.index({ companyId: 1, paymentId: 1 });
