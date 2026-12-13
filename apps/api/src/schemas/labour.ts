import { Schema, Types } from 'mongoose';
import { Id, ObjectId, ts } from './common';

/* Labour: workers and daily attendance (haazri). */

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
