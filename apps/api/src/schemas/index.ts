import { companyScoped } from '../core/tenancy';
import { Schema, Types } from 'mongoose';

const ts = { timestamps: true } as const;
const ObjectId = Schema.Types.ObjectId;
export type Id = Types.ObjectId;

/* ───────────────────────── Identity ───────────────────────── */

export interface Company {
  _id: Id;
  name: string;
  ownerId: Id;
  settings: { timezone: string; progressPromptAt: string; summaryAt: string };
  createdAt: Date;
}
export const CompanySchema = new Schema<Company>(
  {
    name: { type: String, required: true },
    ownerId: { type: ObjectId, ref: 'User' },
    settings: {
      timezone: { type: String, default: 'Asia/Kolkata' },
      progressPromptAt: { type: String, default: '18:00' },
      summaryAt: { type: String, default: '19:00' },
    },
  },
  ts,
);

export interface Site {
  _id: Id;
  companyId: Id;
  name: string;
  aliases: string[];
  active: boolean;
  createdAt: Date;
}
export const SiteSchema = new Schema<Site>(
  {
    companyId: { type: ObjectId, required: true, index: true },
    name: { type: String, required: true },
    aliases: { type: [String], default: [] },
    active: { type: Boolean, default: true },
  },
  ts,
);

/** An owner or a site engineer/supervisor. One phone = one user = one company (MVP). */
export interface User {
  _id: Id;
  phone: string;
  name: string;
  companyId: Id;
  role: 'OWNER' | 'SUPERVISOR';
  siteIds: Id[];
  active: boolean;
  createdAt: Date;
}
export const UserSchema = new Schema<User>(
  {
    phone: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    companyId: { type: ObjectId, required: true, index: true },
    role: { type: String, enum: ['OWNER', 'SUPERVISOR'], required: true },
    siteIds: { type: [ObjectId], default: [] },
    active: { type: Boolean, default: true },
  },
  ts,
);

/** Material dealer / supplier. Zero signup: exists per company, keyed by phone. */
export interface Dealer {
  _id: Id;
  companyId: Id;
  name: string;
  phone?: string | null;
  createdAt: Date;
}
export const DealerSchema = new Schema<Dealer>(
  {
    companyId: { type: ObjectId, required: true, index: true },
    name: { type: String, required: true },
    phone: { type: String, default: null, index: true },
  },
  ts,
);

/**
 * A trade subcontractor (plumber, electrician, tile fixer, labour thekedar …). Talks to OCTO
 * 1:1: work photos, measurements and payout requests, verified by the site supervisor.
 */
export interface Trade {
  _id: Id;
  companyId: Id;
  name: string;
  phone: string;
  trade: string;
  siteIds: Id[];
  active: boolean;
  createdAt: Date;
}
export const TradeSchema = new Schema<Trade>(
  {
    companyId: { type: ObjectId, required: true, index: true },
    name: { type: String, required: true },
    phone: { type: String, required: true, index: true },
    trade: { type: String, default: 'Subcon' },
    siteIds: { type: [ObjectId], default: [] },
    active: { type: Boolean, default: true },
  },
  ts,
);

/* ───────────────────────── Conversation ───────────────────────── */

/** Questions the bot can be waiting on an answer to (see FlowRoutes.replies). */
export type AwaitingType =
  | 'ONBOARD_NAME'
  | 'ONBOARD_COMPANY'
  | 'ONBOARD_SITE'
  | 'ADD_PERSON'
  | 'PICK_SITE'
  | 'PAYEE_LABEL'
  | 'DEALER_PHONE'
  | 'DEALER_NAME'
  | 'DISPUTE_NOTE'
  | 'EXPENSE_CLARIFY'
  | 'UPI_CLARIFY'
  | 'CHALLAN_CLARIFY'
  | 'PROGRESS'
  | 'HAAZRI'
  | 'TRANSFER_NOTE'
  | 'INDENT_QTY'
  | 'RECEIPT_AMOUNT';

export interface Awaiting {
  type: AwaitingType;
  data?: any;
  expiresAt?: Date | null;
  /** Conversation the question was asked in, when not the 1:1 chat (a group key). */
  conv?: string | null;
}
export interface ConversationState {
  _id: Id;
  phone: string;
  channel: string;
  lastInboundAt?: Date | null;
  activeSiteId?: Id | null;
  awaiting?: Awaiting | null;
  lastAction?: { kind: string; id: string; at: Date } | null;
}
export const ConversationStateSchema = new Schema<ConversationState>(
  {
    phone: { type: String, required: true, unique: true },
    channel: { type: String, default: 'web' },
    lastInboundAt: { type: Date, default: null },
    activeSiteId: { type: ObjectId, default: null },
    awaiting: { type: Schema.Types.Mixed, default: null },
    lastAction: { type: Schema.Types.Mixed, default: null },
  },
  ts,
);

/**
 * A group chat OCTO is part of (site group: owner + engineers + munshi …). Messages in it are
 * logged under the conversation key `g:<_id>`; the sender is kept in meta.from.
 * On WhatsApp the group is created by the business (Groups API) and `externalId` is its id.
 */
export interface Group {
  _id: Id;
  companyId: Id;
  name: string;
  siteId?: Id | null;
  channel: string;
  externalId?: string | null;
  /** WhatsApp: request id of the create call, matched when the group_create webhook arrives. */
  requestId?: string | null;
  inviteLink?: string | null;
  members: string[];
  createdBy: Id;
  active: boolean;
  createdAt: Date;
}
export const GroupSchema = new Schema<Group>(
  {
    companyId: { type: ObjectId, required: true, index: true },
    name: { type: String, required: true },
    siteId: { type: ObjectId, default: null },
    channel: { type: String, default: 'web' },
    externalId: { type: String, default: null },
    requestId: { type: String, default: null },
    inviteLink: { type: String, default: null },
    members: { type: [String], default: [], index: true },
    createdBy: { type: ObjectId, required: true },
    active: { type: Boolean, default: true },
  },
  ts,
);
GroupSchema.index({ channel: 1, externalId: 1 }, { unique: true, partialFilterExpression: { externalId: { $type: 'string' } } });

/** Every message in or out, on any channel. The web simulator renders straight from this. */
export interface MessageLog {
  _id: Id;
  /** Conversation key: the user's phone for a 1:1 chat, `g:<groupId>` for a group. */
  phone: string;
  direction: 'in' | 'out';
  channel: string;
  externalId?: string | null;
  type: string;
  text?: string | null;
  mediaId?: Id | null;
  payload?: any;
  status: string;
  meta?: any;
  createdAt: Date;
}
export const MessageLogSchema = new Schema<MessageLog>(
  {
    phone: { type: String, required: true, index: true },
    direction: { type: String, enum: ['in', 'out'], required: true },
    channel: { type: String, required: true },
    externalId: { type: String, default: null },
    type: { type: String, required: true },
    text: { type: String, default: null },
    mediaId: { type: ObjectId, default: null },
    payload: { type: Schema.Types.Mixed, default: null },
    status: { type: String, default: 'sent' },
    meta: { type: Schema.Types.Mixed, default: null },
  },
  ts,
);
MessageLogSchema.index(
  { channel: 1, externalId: 1 },
  { unique: true, partialFilterExpression: { direction: 'in', externalId: { $type: 'string' } } },
);

export interface Media {
  _id: Id;
  companyId?: Id | null;
  phone: string;
  mimeType: string;
  filename?: string | null;
  size: number;
  storageKey: string;
  /** Where the file was written: local disk or S3. Older records have none (disk). */
  storage?: 'disk' | 's3' | null;
  sha256: string;
  dhash?: string | null;
  kind?: string | null;
  createdAt: Date;
}
export const MediaSchema = new Schema<Media>(
  {
    companyId: { type: ObjectId, default: null, index: true },
    phone: { type: String, required: true },
    mimeType: { type: String, required: true },
    filename: { type: String, default: null },
    size: Number,
    storageKey: { type: String, required: true },
    storage: { type: String, default: null },
    sha256: { type: String, index: true },
    dhash: { type: String, default: null },
    kind: { type: String, default: null },
  },
  ts,
);

/* ───────────────────────── Ledger ───────────────────────── */

/**
 * Append-only money ledger.
 *  - IMPREST: cash handed to an engineer for a site (credits holder's site wallet).
 *  - EXPENSE: money spent at a site. mode=CASH debits holder's wallet; mode=UPI is bank money.
 * Corrections never edit amounts: the original is marked REVERSED and a new entry is written.
 */
export interface LedgerEntry {
  _id: Id;
  companyId: Id;
  siteId: Id;
  groupId: string;
  kind: 'IMPREST' | 'EXPENSE';
  mode: 'CASH' | 'UPI';
  holderId?: Id | null;
  category?: string | null;
  item?: string | null;
  qty?: number | null;
  unit?: string | null;
  amount: number;
  paidTo?: string | null;
  createdBy: Id;
  sourceMessageId?: Id | null;
  mediaIds: Id[];
  upiPaymentId?: Id | null;
  status: 'ACTIVE' | 'REVERSED';
  reversedAt?: Date | null;
  reversedReason?: string | null;
  replacesGroupId?: string | null;
  flags: string[];
  occurredAt: Date;
  createdAt: Date;
}
export const LedgerEntrySchema = new Schema<LedgerEntry>(
  {
    companyId: { type: ObjectId, required: true, index: true },
    siteId: { type: ObjectId, required: true, index: true },
    groupId: { type: String, required: true, index: true },
    kind: { type: String, enum: ['IMPREST', 'EXPENSE'], required: true },
    mode: { type: String, enum: ['CASH', 'UPI'], default: 'CASH' },
    holderId: { type: ObjectId, default: null, index: true },
    category: { type: String, default: null },
    item: { type: String, default: null },
    qty: { type: Number, default: null },
    unit: { type: String, default: null },
    amount: { type: Number, required: true },
    paidTo: { type: String, default: null },
    createdBy: { type: ObjectId, required: true },
    sourceMessageId: { type: ObjectId, default: null },
    mediaIds: { type: [ObjectId], default: [] },
    upiPaymentId: { type: ObjectId, default: null },
    status: { type: String, enum: ['ACTIVE', 'REVERSED'], default: 'ACTIVE' },
    reversedAt: { type: Date, default: null },
    reversedReason: { type: String, default: null },
    replacesGroupId: { type: String, default: null },
    flags: { type: [String], default: [] },
    occurredAt: { type: Date, default: () => new Date() },
  },
  ts,
);

export interface Payee {
  _id: Id;
  companyId: Id;
  upiId?: string | null;
  nameKey: string;
  name: string;
  label?: string | null;
  siteId?: Id | null;
  category?: string | null;
  ignore: boolean;
  createdAt: Date;
}
export const PayeeSchema = new Schema<Payee>(
  {
    companyId: { type: ObjectId, required: true, index: true },
    upiId: { type: String, default: null },
    nameKey: { type: String, required: true },
    name: { type: String, required: true },
    label: { type: String, default: null },
    siteId: { type: ObjectId, default: null },
    category: { type: String, default: null },
    ignore: { type: Boolean, default: false },
  },
  ts,
);

export type UpiStatus = 'AUTO_TAGGED' | 'PENDING_TAG' | 'TAGGED' | 'IGNORED' | 'DUPLICATE';
export interface UpiPayment {
  _id: Id;
  companyId: Id;
  submittedBy: Id;
  amount: number;
  payeeName?: string | null;
  upiId?: string | null;
  utr?: string | null;
  app?: string | null;
  paidAt: Date;
  mediaId?: Id | null;
  status: UpiStatus;
  payeeId?: Id | null;
  siteId?: Id | null;
  category?: string | null;
  ledgerGroupId?: string | null;
  promptedAt?: Date | null;
  createdAt: Date;
}
export const UpiPaymentSchema = new Schema<UpiPayment>(
  {
    companyId: { type: ObjectId, required: true, index: true },
    submittedBy: { type: ObjectId, required: true },
    amount: { type: Number, required: true },
    payeeName: { type: String, default: null },
    upiId: { type: String, default: null },
    utr: { type: String, default: null },
    app: { type: String, default: null },
    paidAt: { type: Date, default: () => new Date() },
    mediaId: { type: ObjectId, default: null },
    status: { type: String, required: true },
    payeeId: { type: ObjectId, default: null },
    siteId: { type: ObjectId, default: null },
    category: { type: String, default: null },
    ledgerGroupId: { type: String, default: null },
    promptedAt: { type: Date, default: null },
  },
  ts,
);
UpiPaymentSchema.index(
  { companyId: 1, utr: 1 },
  { unique: true, partialFilterExpression: { utr: { $type: 'string' }, status: { $ne: 'DUPLICATE' } } },
);

/* ───────────────────────── Materials & progress ───────────────────────── */

export type ReceiptStatus = 'AWAITING_DEALER_PHONE' | 'PENDING_DEALER' | 'VERIFIED' | 'DISPUTED';
export interface MaterialReceipt {
  _id: Id;
  companyId: Id;
  siteId: Id;
  dealerId?: Id | null;
  dealerName: string;
  items: { material: string; brand?: string | null; qty?: number | null; unit?: string | null }[];
  challanNumber?: string | null;
  vehicleNumber?: string | null;
  amount?: number | null;
  mediaIds: Id[];
  loggedBy: Id;
  status: ReceiptStatus;
  dealerNotifiedAt?: Date | null;
  verifiedAt?: Date | null;
  disputedAt?: Date | null;
  disputeNote?: string | null;
  sourceMessageId?: Id | null;
  /** Flow 12: the approved indent this delivery fulfils. */
  indentId?: Id | null;
  createdAt: Date;
}
export const MaterialReceiptSchema = new Schema<MaterialReceipt>(
  {
    companyId: { type: ObjectId, required: true, index: true },
    siteId: { type: ObjectId, required: true, index: true },
    dealerId: { type: ObjectId, default: null },
    dealerName: { type: String, required: true },
    items: {
      type: [new Schema({ material: String, brand: String, qty: Number, unit: String }, { _id: false })],
      default: [],
    },
    challanNumber: { type: String, default: null },
    vehicleNumber: { type: String, default: null },
    amount: { type: Number, default: null },
    mediaIds: { type: [ObjectId], default: [] },
    loggedBy: { type: ObjectId, required: true },
    status: { type: String, required: true },
    dealerNotifiedAt: { type: Date, default: null },
    verifiedAt: { type: Date, default: null },
    disputedAt: { type: Date, default: null },
    disputeNote: { type: String, default: null },
    sourceMessageId: { type: ObjectId, default: null },
    indentId: { type: ObjectId, default: null },
  },
  ts,
);

export interface DailyProgress {
  _id: Id;
  companyId: Id;
  siteId: Id;
  dateKey: string;
  work: string[];
  mistriCount?: number | null;
  beldarCount?: number | null;
  otherLabourCount?: number | null;
  notes: string[];
  photoIds: Id[];
  reportedBy: Id[];
  promptedAt?: Date | null;
  updatedAt: Date;
}
export const DailyProgressSchema = new Schema<DailyProgress>(
  {
    companyId: { type: ObjectId, required: true, index: true },
    siteId: { type: ObjectId, required: true },
    dateKey: { type: String, required: true },
    work: { type: [String], default: [] },
    mistriCount: { type: Number, default: null },
    beldarCount: { type: Number, default: null },
    otherLabourCount: { type: Number, default: null },
    notes: { type: [String], default: [] },
    photoIds: { type: [ObjectId], default: [] },
    reportedBy: { type: [ObjectId], default: [] },
    promptedAt: { type: Date, default: null },
  },
  ts,
);
DailyProgressSchema.index({ siteId: 1, dateKey: 1 }, { unique: true });

/** Private alerts for the owner (duplicate bill, rate spike, dispute). */
export interface Alert {
  _id: Id;
  companyId: Id;
  kind: 'DUPLICATE_BILL' | 'DUPLICATE_UTR' | 'RATE_SPIKE' | 'DISPUTE' | string;
  message: string;
  refs?: any;
  status?: 'OPEN' | 'APPROVED' | 'REJECTED' | null;
  resolvedAt?: Date | null;
  createdAt: Date;
}
export const AlertSchema = new Schema<Alert>(
  {
    companyId: { type: ObjectId, required: true, index: true },
    kind: { type: String, required: true },
    message: { type: String, required: true },
    refs: { type: Schema.Types.Mixed, default: null },
    status: { type: String, default: 'OPEN' },
    resolvedAt: { type: Date, default: null },
  },
  ts,
);

/* ───────────────────────── Labour (Flow 10) ───────────────────────── */

/** A daily-wage worker (mistri, beldar …) with a rate, at a site. */
export interface Worker {
  _id: Id;
  companyId: Id;
  siteId?: Id | null;
  name: string;
  kind: string;
  dailyRate: number;
  active: boolean;
  createdAt: Date;
}
export const WorkerSchema = new Schema<Worker>(
  {
    companyId: { type: ObjectId, required: true, index: true },
    siteId: { type: ObjectId, default: null },
    name: { type: String, required: true },
    kind: { type: String, default: 'Labour' },
    dailyRate: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
  },
  ts,
);

/** Morning haazri for one site and day: labour photo, live location, head count, who came. */
export interface Attendance {
  _id: Id;
  companyId: Id;
  siteId: Id;
  dateKey: string;
  headCount?: number | null;
  present: Id[];
  mediaIds: Id[];
  location?: { latitude: number; longitude: number } | null;
  reportedBy: Id;
  createdAt: Date;
}
export const AttendanceSchema = new Schema<Attendance>(
  {
    companyId: { type: ObjectId, required: true, index: true },
    siteId: { type: ObjectId, required: true },
    dateKey: { type: String, required: true },
    headCount: { type: Number, default: null },
    present: { type: [ObjectId], default: [] },
    mediaIds: { type: [ObjectId], default: [] },
    location: { type: Schema.Types.Mixed, default: null },
    reportedBy: { type: ObjectId, required: true },
  },
  ts,
);
AttendanceSchema.index({ siteId: 1, dateKey: 1 }, { unique: true });

/* ───────────────────────── Indent (Flow 12) ───────────────────────── */

export type IndentStatus = 'PENDING_APPROVAL' | 'ORDERED' | 'HOLD' | 'DELIVERED';
export interface Indent {
  _id: Id;
  companyId: Id;
  siteId: Id;
  number: number;
  items: { material: string; brand?: string | null; qty?: number | null; unit?: string | null }[];
  dealerId?: Id | null;
  dealerName?: string | null;
  requestedBy: Id;
  status: IndentStatus;
  approvedAt?: Date | null;
  orderedAt?: Date | null;
  deliveredAt?: Date | null;
  receiptIds: Id[];
  createdAt: Date;
}
export const IndentSchema = new Schema<Indent>(
  {
    companyId: { type: ObjectId, required: true, index: true },
    siteId: { type: ObjectId, required: true },
    number: { type: Number, required: true },
    items: {
      type: [new Schema({ material: String, brand: String, qty: Number, unit: String }, { _id: false })],
      default: [],
    },
    dealerId: { type: ObjectId, default: null },
    dealerName: { type: String, default: null },
    requestedBy: { type: ObjectId, required: true },
    status: { type: String, required: true },
    approvedAt: { type: Date, default: null },
    orderedAt: { type: Date, default: null },
    deliveredAt: { type: Date, default: null },
    receiptIds: { type: [ObjectId], default: [] },
  },
  ts,
);

/* ───────────────────────── Trades (Flow 13) ───────────────────────── */

/** A subcontractor's work update or payout request, verified on site, then paid. */
export type TradeJobStatus = 'PENDING_VERIFY' | 'VERIFIED' | 'REJECTED' | 'PAID';
export interface TradeJob {
  _id: Id;
  companyId: Id;
  siteId: Id;
  tradeId: Id;
  kind: 'WORK' | 'PAYOUT';
  work?: string | null;
  qty?: number | null;
  unit?: string | null;
  amount?: number | null;
  mediaIds: Id[];
  status: TradeJobStatus;
  verifiedBy?: Id | null;
  verifiedAt?: Date | null;
  paidAt?: Date | null;
  paidAmount?: number | null;
  advanceDeducted?: number | null;
  ledgerGroupId?: string | null;
  createdAt: Date;
}
export const TradeJobSchema = new Schema<TradeJob>(
  {
    companyId: { type: ObjectId, required: true, index: true },
    siteId: { type: ObjectId, required: true },
    tradeId: { type: ObjectId, required: true, index: true },
    kind: { type: String, required: true },
    work: { type: String, default: null },
    qty: { type: Number, default: null },
    unit: { type: String, default: null },
    amount: { type: Number, default: null },
    mediaIds: { type: [ObjectId], default: [] },
    status: { type: String, required: true },
    verifiedBy: { type: ObjectId, default: null },
    verifiedAt: { type: Date, default: null },
    paidAt: { type: Date, default: null },
    paidAmount: { type: Number, default: null },
    advanceDeducted: { type: Number, default: null },
    ledgerGroupId: { type: String, default: null },
  },
  ts,
);

/* ───────────────────────── Transfers & rentals (Flow 14) ───────────────────────── */

export interface Transfer {
  _id: Id;
  companyId: Id;
  fromSiteId: Id;
  toSiteId: Id;
  items: { material: string; brand?: string | null; qty?: number | null; unit?: string | null }[];
  sentBy: Id;
  status: 'IN_TRANSIT' | 'RECEIVED';
  receivedBy?: Id | null;
  receivedAt?: Date | null;
  note?: string | null;
  mediaIds: Id[];
  createdAt: Date;
}
export const TransferSchema = new Schema<Transfer>(
  {
    companyId: { type: ObjectId, required: true, index: true },
    fromSiteId: { type: ObjectId, required: true },
    toSiteId: { type: ObjectId, required: true },
    items: {
      type: [new Schema({ material: String, brand: String, qty: Number, unit: String }, { _id: false })],
      default: [],
    },
    sentBy: { type: ObjectId, required: true },
    status: { type: String, default: 'IN_TRANSIT' },
    receivedBy: { type: ObjectId, default: null },
    receivedAt: { type: Date, default: null },
    note: { type: String, default: null },
    mediaIds: { type: [ObjectId], default: [] },
  },
  ts,
);

/** Shuttering / equipment on hire: the rent clock runs until it is returned. */
export interface Rental {
  _id: Id;
  companyId: Id;
  siteId: Id;
  item: string;
  qty: number;
  unit?: string | null;
  ratePerDay: number;
  vendor?: string | null;
  startedAt: Date;
  returnedAt?: Date | null;
  loggedBy: Id;
  lastNudgedAt?: Date | null;
  createdAt: Date;
}
export const RentalSchema = new Schema<Rental>(
  {
    companyId: { type: ObjectId, required: true, index: true },
    siteId: { type: ObjectId, required: true },
    item: { type: String, required: true },
    qty: { type: Number, default: 1 },
    unit: { type: String, default: null },
    ratePerDay: { type: Number, default: 0 },
    vendor: { type: String, default: null },
    startedAt: { type: Date, default: () => new Date() },
    returnedAt: { type: Date, default: null },
    loggedBy: { type: ObjectId, required: true },
    lastNudgedAt: { type: Date, default: null },
  },
  ts,
);

/* ───────────────────────── Client RA bill (Flow 9) ───────────────────────── */

export interface RaBill {
  _id: Id;
  companyId: Id;
  siteId: Id;
  number: number;
  from: Date;
  to: Date;
  previousClaim: number;
  currentClaim: number;
  mediaId?: Id | null;
  createdBy: Id;
  createdAt: Date;
}
export const RaBillSchema = new Schema<RaBill>(
  {
    companyId: { type: ObjectId, required: true, index: true },
    siteId: { type: ObjectId, required: true },
    number: { type: Number, required: true },
    from: { type: Date, required: true },
    to: { type: Date, required: true },
    previousClaim: { type: Number, default: 0 },
    currentClaim: { type: Number, default: 0 },
    mediaId: { type: ObjectId, default: null },
    createdBy: { type: ObjectId, required: true },
  },
  ts,
);

/* ───────────────────────── Website demo requests (sales pipeline) ───────────────────────── */

export type LeadStatus = 'NEW' | 'CONTACTED' | 'DEMO' | 'WON' | 'LOST';
export const LEAD_STATUSES: LeadStatus[] = ['NEW', 'CONTACTED', 'DEMO', 'WON', 'LOST'];
export interface LeadActivity {
  at: Date;
  kind: 'CREATED' | 'NOTE' | 'CALL' | 'STATUS' | 'FOLLOW_UP' | 'CONVERTED';
  text: string;
  by: string;
}
export interface Lead {
  _id: Id;
  name: string;
  phone: string;
  company?: string | null;
  city?: string | null;
  sites?: string | null;
  role?: string | null;
  message?: string | null;
  source?: string | null;
  utm?: Record<string, string>;
  status: LeadStatus;
  note?: string | null;
  followUpAt?: Date | null;
  /** The customer company this lead became. */
  companyId?: Id | null;
  activity: LeadActivity[];
  createdAt: Date;
  updatedAt: Date;
}
export const LeadSchema = new Schema<Lead>(
  {
    name: { type: String, required: true },
    phone: { type: String, required: true, index: true },
    company: { type: String, default: null },
    city: { type: String, default: null },
    sites: { type: String, default: null },
    role: { type: String, default: null },
    message: { type: String, default: null },
    source: { type: String, default: null },
    utm: { type: Object, default: {} },
    status: { type: String, enum: LEAD_STATUSES, default: 'NEW', index: true },
    note: { type: String, default: null },
    followUpAt: { type: Date, default: null },
    companyId: { type: ObjectId, default: null },
    activity: {
      type: [{ _id: false, at: Date, kind: String, text: String, by: String }],
      default: [],
    },
  },
  ts,
);

/* ───────────────────────── AI audit ───────────────────────── */

/** Who a model call was made for. Every field is optional: some calls have no company yet. */
export interface LlmCallWho {
  companyId?: Id | null;
  siteId?: Id | null;
  userId?: Id | null;
  role?: string | null;
  phone?: string | null;
  channel?: string | null;
  messageLogId?: Id | null;
}

export interface LlmUsage {
  inputTokens: number;
  inputByType: { text: number; audio: number; image: number };
  cachedTokens: number;
  /** Answer tokens, not counting thinking. */
  outputTokens: number;
  thinkingTokens: number;
  totalTokens: number;
}

export interface LlmCost {
  currency: 'USD';
  input: number;
  output: number;
  total: number;
  totalInr: number;
  /** False when no price is configured for this model (cost shows 0). */
  priced: boolean;
  /** Prices used, per million tokens, so old records stay right after prices change. */
  rates: { inputPerM: number; audioInputPerM: number; cachedPerM: number; outputPerM: number; usdInr: number };
}

/** One call to a language model (collection `llm_calls`): for auditing spend. */
export interface LlmCall {
  _id: Id;
  provider: string;
  model: string;
  engine: string;
  purpose: string;
  /** voice, image or text: what the model had to read. */
  inputKind: 'voice' | 'image' | 'text';
  hint?: string | null;
  attempt: number;
  status: 'ok' | 'error';
  error?: string | null;
  httpStatus?: number | null;
  latencyMs: number;
  who: LlmCallWho;
  input: {
    promptVersion: string;
    userPrompt: string;
    text?: string | null;
    media: { kind: string; mediaId?: Id | null; mimeType: string; bytes: number }[];
    params: any;
  };
  output: { text?: string | null; parsed?: any; finishReason?: string | null };
  usage?: LlmUsage | null;
  cost?: LlmCost | null;
  /** Exact request (media and system prompt left out) and response. Cleared after 180 days. */
  raw?: { request: any; response: any } | null;
  createdAt: Date;
}
export const LlmCallSchema = new Schema<LlmCall>(
  {
    provider: { type: String, required: true },
    model: { type: String, required: true },
    engine: { type: String, required: true },
    purpose: { type: String, default: 'interpret' },
    inputKind: { type: String, enum: ['voice', 'image', 'text'], required: true },
    hint: { type: String, default: null },
    attempt: { type: Number, default: 1 },
    status: { type: String, enum: ['ok', 'error'], required: true },
    error: { type: String, default: null },
    httpStatus: { type: Number, default: null },
    latencyMs: { type: Number, default: 0 },
    who: {
      companyId: { type: ObjectId, default: null },
      siteId: { type: ObjectId, default: null },
      userId: { type: ObjectId, default: null },
      role: { type: String, default: null },
      phone: { type: String, default: null },
      channel: { type: String, default: null },
      messageLogId: { type: ObjectId, default: null },
    },
    input: { type: Schema.Types.Mixed, default: null },
    output: { type: Schema.Types.Mixed, default: null },
    usage: { type: Schema.Types.Mixed, default: null },
    cost: { type: Schema.Types.Mixed, default: null },
    raw: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'llm_calls', minimize: false },
);
LlmCallSchema.index({ createdAt: -1 });
LlmCallSchema.index({ 'who.companyId': 1, createdAt: -1 });
LlmCallSchema.index({ model: 1, createdAt: -1 });
LlmCallSchema.index({ 'cost.total': -1 });

/** Each distinct system prompt, stored once (collection `llm_prompts`); calls point at it by version. */
export interface LlmPrompt {
  _id: Id;
  version: string;
  text: string;
  chars: number;
  firstUsedAt: Date;
}
export const LlmPromptSchema = new Schema<LlmPrompt>(
  {
    version: { type: String, required: true, unique: true },
    text: { type: String, required: true },
    chars: { type: Number, default: 0 },
    firstUsedAt: { type: Date, default: () => new Date() },
  },
  { collection: 'llm_prompts' },
);

export const MODELS = [
  { name: 'Lead', schema: LeadSchema },
  { name: 'Company', schema: CompanySchema },
  { name: 'Site', schema: SiteSchema },
  { name: 'User', schema: UserSchema },
  { name: 'Dealer', schema: DealerSchema },
  { name: 'Trade', schema: TradeSchema },
  { name: 'ConversationState', schema: ConversationStateSchema },
  { name: 'Group', schema: GroupSchema },
  { name: 'MessageLog', schema: MessageLogSchema },
  { name: 'Media', schema: MediaSchema },
  { name: 'LedgerEntry', schema: LedgerEntrySchema },
  { name: 'Payee', schema: PayeeSchema },
  { name: 'UpiPayment', schema: UpiPaymentSchema },
  { name: 'MaterialReceipt', schema: MaterialReceiptSchema },
  { name: 'DailyProgress', schema: DailyProgressSchema },
  { name: 'Alert', schema: AlertSchema },
  { name: 'Worker', schema: WorkerSchema },
  { name: 'Attendance', schema: AttendanceSchema },
  { name: 'Indent', schema: IndentSchema },
  { name: 'TradeJob', schema: TradeJobSchema },
  { name: 'Transfer', schema: TransferSchema },
  { name: 'Rental', schema: RentalSchema },
  { name: 'RaBill', schema: RaBillSchema },
  { name: 'LlmCall', schema: LlmCallSchema },
  { name: 'LlmPrompt', schema: LlmPromptSchema },
];

/** Platform-wide collections, read by the OCTO admin across customers: not company-scoped. */
const PLATFORM_MODELS = new Set(['Lead', 'LlmCall']);
for (const m of MODELS) {
  const schema = m.schema as unknown as Schema;
  if (!PLATFORM_MODELS.has(m.name) && schema.path('companyId')) schema.plugin(companyScoped, { model: m.name });
}
