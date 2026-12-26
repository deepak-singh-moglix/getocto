import { Schema } from 'mongoose';
import { Id, ObjectId, ts } from './common';

/* Material moved between sites and equipment on hire. */

export interface Transfer {
  id: string;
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
  id: string;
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
