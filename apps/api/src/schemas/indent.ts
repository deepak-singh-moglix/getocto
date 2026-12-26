import { Schema } from 'mongoose';
import { Id, ObjectId, ts } from './common';

/* Material requests (indents) from site to owner to dealer. */

export type IndentStatus = 'PENDING_APPROVAL' | 'ORDERED' | 'HOLD' | 'DELIVERED';
export interface Indent {
  id: string;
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
