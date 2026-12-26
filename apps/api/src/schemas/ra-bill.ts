import { Schema } from 'mongoose';
import { Id, ObjectId, ts } from './common';

/* Running-account bills sent to the client. */

export interface RaBill {
  id: string;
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
