import { Schema } from 'mongoose';
import { Id, ObjectId, ts } from './common';

/* Material deliveries (dealer-verified), daily progress reports and owner alerts. */

export type ReceiptStatus = 'AWAITING_DEALER_PHONE' | 'PENDING_DEALER' | 'VERIFIED' | 'DISPUTED';
export interface MaterialReceipt {
  id: string;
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
  id: string;
  companyId: Id;
  siteId: Id;
  dateKey: string;
  work: string[];
  mistriCount?: number | null;
  beldarCount?: number | null;
  otherLabourCount?: number | null;
  /** Contractor teams from a DPR; a later report for the same day replaces them. */
  crews: { contractor?: string | null; trade?: string | null; count?: number | null; location?: string | null }[];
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
    crews: { type: [{ _id: false, contractor: String, trade: String, count: Number, location: String }], default: [] },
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
  id: string;
  companyId: Id;
  kind: 'DUPLICATE_BILL' | 'DUPLICATE_UTR' | 'RATE_SPIKE' | 'DISPUTE' | string;
  message: string;
  refs?: any;
  /** INFO: a notice that needs no decision (budget alerts). */
  status?: 'OPEN' | 'APPROVED' | 'REJECTED' | 'INFO' | null;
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
