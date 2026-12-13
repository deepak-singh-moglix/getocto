import { Schema } from 'mongoose';
import { Id, ObjectId, ts } from './common';

/* Who: companies, their sites, people, dealers and subcontractors. */

export interface Company {
  _id: Id;
  name: string;
  ownerId: Id;
  settings: { timezone: string; progressPromptAt: string; summaryAt: string };
  createdAt: Date;
}
export const CompanySchema = new Schema<Company>(
  {
    name: { type: String, required: true },
    ownerId: { type: ObjectId, ref: 'User' },
    settings: {
      timezone: { type: String, default: 'Asia/Kolkata' },
      progressPromptAt: { type: String, default: '18:00' },
      summaryAt: { type: String, default: '19:00' },
    },
  },
  ts,
);

export interface Site {
  _id: Id;
  companyId: Id;
  name: string;
  aliases: string[];
  active: boolean;
  createdAt: Date;
}
export const SiteSchema = new Schema<Site>(
  {
    companyId: { type: ObjectId, required: true, index: true },
    name: { type: String, required: true },
    aliases: { type: [String], default: [] },
    active: { type: Boolean, default: true },
  },
  ts,
);

/** An owner or a site engineer/supervisor. One phone = one user = one company (MVP). */
export interface User {
  _id: Id;
  phone: string;
  name: string;
  companyId: Id;
  role: 'OWNER' | 'SUPERVISOR';
  siteIds: Id[];
  active: boolean;
  createdAt: Date;
}
export const UserSchema = new Schema<User>(
  {
    phone: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    companyId: { type: ObjectId, required: true, index: true },
    role: { type: String, enum: ['OWNER', 'SUPERVISOR'], required: true },
    siteIds: { type: [ObjectId], default: [] },
    active: { type: Boolean, default: true },
  },
  ts,
);

/** Material dealer / supplier. Zero signup: exists per company, keyed by phone. */
export interface Dealer {
  _id: Id;
  companyId: Id;
  name: string;
  phone?: string | null;
  createdAt: Date;
}
export const DealerSchema = new Schema<Dealer>(
  {
    companyId: { type: ObjectId, required: true, index: true },
    name: { type: String, required: true },
    phone: { type: String, default: null, index: true },
  },
  ts,
);

/**
 * A trade subcontractor (plumber, electrician, tile fixer, labour thekedar …). Talks to OCTO
 * 1:1: work photos, measurements and payout requests, verified by the site supervisor.
 */
export interface Trade {
  _id: Id;
  companyId: Id;
  name: string;
  phone: string;
  trade: string;
  siteIds: Id[];
  active: boolean;
  createdAt: Date;
}
export const TradeSchema = new Schema<Trade>(
  {
    companyId: { type: ObjectId, required: true, index: true },
    name: { type: String, required: true },
    phone: { type: String, required: true, index: true },
    trade: { type: String, default: 'Subcon' },
    siteIds: { type: [ObjectId], default: [] },
    active: { type: Boolean, default: true },
  },
  ts,
);
