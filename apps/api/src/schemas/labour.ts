import { Schema } from 'mongoose';
import { Id, ObjectId, ts } from './common';

/* Labour: workers and daily attendance (haazri). */

/** A daily-wage worker (mistri, beldar …) with a rate, at a site. */
export interface Worker {
  id: string;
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
  id: string;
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

/** One worker's line in a weekly wage sheet. */
export interface WageLine {
  workerId: Id;
  name: string;
  kind: string;
  rate: number;
  days: number;
  gross: number;
  /** Kharchi (cash advances) given to the worker in the week. */
  advance: number;
  /** Hafta already paid to the worker in the week (one-by-one "Raju hafta"). */
  paid: number;
  /** Left over from the last paid sheet: negative when advances were more than the wages. */
  carry: number;
  net: number;
}

/**
 * A site's hafta for one wage week, saved when the owner approves it or it is paid, so what is
 * paid is what was approved. Weeks with no saved sheet are worked out live from haazri.
 */
export interface WageSheet {
  id: string;
  companyId: Id;
  siteId: Id;
  /** Wage week, IST date keys, both days included. */
  weekFrom: string;
  weekTo: string;
  lines: WageLine[];
  total: number;
  status: 'APPROVED' | 'PAID';
  approvedBy?: Id | null;
  approvedAt?: Date | null;
  paidBy?: Id | null;
  paidAt?: Date | null;
  /** Ledger group of the payment (undo puts the sheet back to approved). */
  groupId?: string | null;
  createdAt: Date;
}
const WageLineSchema = new Schema<WageLine>(
  {
    workerId: { type: ObjectId, required: true },
    name: String,
    kind: String,
    rate: Number,
    days: Number,
    gross: Number,
    advance: Number,
    paid: Number,
    carry: Number,
    net: Number,
  },
  { _id: false },
);
export const WageSheetSchema = new Schema<WageSheet>(
  {
    companyId: { type: ObjectId, required: true, index: true },
    siteId: { type: ObjectId, required: true },
    weekFrom: { type: String, required: true },
    weekTo: { type: String, required: true },
    lines: { type: [WageLineSchema], default: [] },
    total: { type: Number, default: 0 },
    status: { type: String, enum: ['APPROVED', 'PAID'], default: 'APPROVED' },
    approvedBy: { type: ObjectId, default: null },
    approvedAt: { type: Date, default: null },
    paidBy: { type: ObjectId, default: null },
    paidAt: { type: Date, default: null },
    groupId: { type: String, default: null },
  },
  ts,
);
WageSheetSchema.index({ siteId: 1, weekTo: 1 }, { unique: true });
