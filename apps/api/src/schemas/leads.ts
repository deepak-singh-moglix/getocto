import { Schema } from 'mongoose';
import { Id, ObjectId, ts } from './common';

/* Website demo requests: the sales pipeline (platform data, not company-scoped). */

export type LeadStatus = 'NEW' | 'CONTACTED' | 'DEMO' | 'WON' | 'LOST';
export const LEAD_STATUSES: LeadStatus[] = ['NEW', 'CONTACTED', 'DEMO', 'WON', 'LOST'];
export interface LeadActivity {
  at: Date;
  kind: 'CREATED' | 'NOTE' | 'CALL' | 'STATUS' | 'FOLLOW_UP' | 'CONVERTED';
  text: string;
  by: string;
}
export interface Lead {
  id: string;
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
