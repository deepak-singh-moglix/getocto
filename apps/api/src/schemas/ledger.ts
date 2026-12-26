import { Schema } from 'mongoose';
import { Id, ObjectId, ts } from './common';

/* Money: the append-only ledger, UPI payees and payments read from bank SMS/screenshots. */

/**
 * Append-only money ledger.
 *  - IMPREST: cash handed to an engineer for a site (credits holder's site wallet).
 *  - EXPENSE: money spent at a site. mode=CASH debits holder's wallet; mode=UPI is bank money.
 * Corrections never edit amounts: the original is marked REVERSED and a new entry is written.
 */
export interface LedgerEntry {
  id: string;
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
  id: string;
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
  id: string;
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
UpiPaymentSchema.index({ companyId: 1, utr: 1 }, { unique: true, partialFilterExpression: { utr: { $type: 'string' }, status: { $ne: 'DUPLICATE' } } });
