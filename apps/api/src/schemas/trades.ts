import { Schema } from 'mongoose';
import { Id, ObjectId, ts } from './common';

/* Subcontractor work and payout requests. */

/** A subcontractor's work update or payout request, verified on site, then paid. */
export type TradeJobStatus = 'PENDING_VERIFY' | 'VERIFIED' | 'REJECTED' | 'PAID';
export interface TradeJob {
  id: string;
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
