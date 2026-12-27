import { Schema } from 'mongoose';
import { EXPENSE_CATEGORIES, ExpenseCategory } from '../common/types';
import { LANGS, Lang } from '../common/i18n';
import { Id, ObjectId, ts } from './common';

/* Who: companies, their sites, people, dealers and subcontractors. */

export interface Company {
  id: string;
  name: string;
  ownerId: Id;
  /**
   * wageDay: weekday the hafta is paid (0 = Sunday … 6 = Saturday); the wage week ends on it.
   * language: the bot's reply language for the team, unless a person picked their own.
   */
  settings: { timezone: string; progressPromptAt: string; summaryAt: string; wageDay: number; language?: Lang };
  /** The owner runs the site themself ("I am the supervisor"): they get the supervisor prompts too. */
  ownerOnSite?: boolean;
  /** First-week setup nudges: the IST day of the last one, and when every setup step was done. */
  onboarding?: { nudgedOn?: string | null; doneAt?: Date | null };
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
      wageDay: { type: Number, default: 6, min: 0, max: 6 },
      language: { type: String, enum: LANGS, default: 'hinglish' },
    },
    ownerOnSite: { type: Boolean, default: false },
    onboarding: { nudgedOn: { type: String, default: null }, doneAt: { type: Date, default: null } },
  },
  ts,
);

/**
 * What the owner plans to spend on a site over the whole project: a total and/or amounts per
 * expense head. Spend is counted the same way as the portal: active expenses, not PERSONAL.
 */
export interface SiteBudget {
  total: number | null;
  categories: { category: ExpenseCategory; amount: number }[];
  /** Thresholds the owner was already told about ("TOTAL:80", "MATERIAL:100"). */
  alerted: string[];
  updatedAt: Date | null;
}

export interface Site {
  id: string;
  companyId: Id;
  name: string;
  aliases: string[];
  active: boolean;
  budget?: SiteBudget | null;
  createdAt: Date;
}
const SiteBudgetSchema = new Schema<SiteBudget>(
  {
    total: { type: Number, default: null },
    categories: { type: [{ category: { type: String, enum: EXPENSE_CATEGORIES }, amount: Number, _id: false }], default: [] },
    alerted: { type: [String], default: [] },
    updatedAt: { type: Date, default: null },
  },
  { _id: false },
);
export const SiteSchema = new Schema<Site>(
  {
    companyId: { type: ObjectId, required: true, index: true },
    name: { type: String, required: true },
    aliases: { type: [String], default: [] },
    active: { type: Boolean, default: true },
    budget: { type: SiteBudgetSchema, default: null },
  },
  ts,
);

/** An owner or a site engineer/supervisor. One phone = one user = one company (MVP). */
export interface User {
  id: string;
  phone: string;
  name: string;
  companyId: Id;
  role: 'OWNER' | 'SUPERVISOR';
  siteIds: Id[];
  active: boolean;
  /** Reply language this person picked; null = the company's default. */
  language?: Lang | null;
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
    language: { type: String, enum: [...LANGS, null], default: null },
  },
  ts,
);

/** Material dealer / supplier. Zero signup: exists per company, keyed by phone. */
export interface Dealer {
  id: string;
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
  id: string;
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
