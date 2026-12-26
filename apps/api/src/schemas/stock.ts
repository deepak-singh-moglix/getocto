import { Schema } from 'mongoose';
import { Id, ObjectId, ts } from './common';

/*
 * Site stock: what was on hand to start with and what got used, per material. Deliveries are
 * MaterialReceipts and moves between sites are Transfers; StockService adds them all up.
 */

/** OPENING: stock on hand when counting started. USED: issued / consumed that day. ADJUST: register count minus OCTO's (+/-). */
export type StockKind = 'OPENING' | 'USED' | 'ADJUST';

export interface StockEntry {
  id: string;
  companyId: Id;
  siteId: Id;
  /** Canonical material: "cement", "sariya", "ret"… (see materialKey in flows/stock.ts). */
  key: string;
  /** How people say it: "Cement", "Sariya". */
  material: string;
  unit: string;
  dateKey: string;
  kind: StockKind;
  qty: number;
  /** What it went into ("PCC 6+3"), from the register's particulars column. */
  note?: string | null;
  source: 'CHAT' | 'REGISTER';
  /** Entries saved together (one chat message, or one register page): undone together. */
  batchId: Id;
  loggedBy: Id;
  status: 'ACTIVE' | 'UNDONE';
  /** Set when a register page replaced this entry for its day; undoing the page brings it back. */
  replacedBy?: Id | null;
  createdAt: Date;
}
export const StockEntrySchema = new Schema<StockEntry>(
  {
    companyId: { type: ObjectId, required: true, index: true },
    siteId: { type: ObjectId, required: true },
    key: { type: String, required: true },
    material: { type: String, required: true },
    unit: { type: String, required: true },
    dateKey: { type: String, required: true },
    kind: { type: String, required: true },
    qty: { type: Number, required: true },
    note: { type: String, default: null },
    source: { type: String, required: true },
    batchId: { type: ObjectId, required: true, index: true },
    loggedBy: { type: ObjectId, required: true },
    status: { type: String, default: 'ACTIVE' },
    replacedBy: { type: ObjectId, default: null },
  },
  ts,
);
StockEntrySchema.index({ companyId: 1, siteId: 1, key: 1, status: 1 });

/** One line of a stock register page as read (and corrected) before it is saved. */
export interface RegisterRow {
  dateKey?: string | null;
  opening?: number | null;
  received?: number | null;
  used?: number | null;
  /** The balance written on the page; checked against the row's own numbers. */
  balance?: number | null;
  note?: string | null;
  dealerName?: string | null;
}

/** A photographed register page: a DRAFT until the user taps Save. */
export interface StockRegister {
  id: string;
  companyId: Id;
  siteId: Id;
  key: string;
  material: string;
  unit: string;
  rows: RegisterRow[];
  status: 'DRAFT' | 'SAVED' | 'CANCELLED' | 'UNDONE';
  mediaId?: Id | null;
  loggedBy: Id;
  /** Deliveries created from the page's "received" rows (Undo takes them back). */
  receiptIds: Id[];
  /** Of those, the ones still waiting on a dealer pick. */
  awaitingDealer: Id[];
  savedAt?: Date | null;
  createdAt: Date;
}
export const StockRegisterSchema = new Schema<StockRegister>(
  {
    companyId: { type: ObjectId, required: true, index: true },
    siteId: { type: ObjectId, required: true },
    key: { type: String, required: true },
    material: { type: String, required: true },
    unit: { type: String, required: true },
    rows: {
      type: [
        new Schema({ dateKey: String, opening: Number, received: Number, used: Number, balance: Number, note: String, dealerName: String }, { _id: false }),
      ],
      default: [],
    },
    status: { type: String, default: 'DRAFT' },
    mediaId: { type: ObjectId, default: null },
    loggedBy: { type: ObjectId, required: true },
    receiptIds: { type: [ObjectId], default: [] },
    awaitingDealer: { type: [ObjectId], default: [] },
    savedAt: { type: Date, default: null },
  },
  ts,
);
