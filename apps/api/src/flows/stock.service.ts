import { Types } from 'mongoose';
import { MaterialItem } from '../common/types';
import { StockRegister } from '../schemas';

export interface StockLevel {
  key: string;
  material: string;
  unit: string;
  qty: number;
  /** Average daily use over the last two weeks (days with use only), or null. */
  perDay: number | null;
  /** Whole days the stock lasts at that rate, or null. */
  daysLeft: number | null;
}

/** What saving a register page will do, shown before the user taps Save. */
export interface RegisterPlan {
  key: string;
  unit: string;
  opening: { dateKey: string; qty: number; already: boolean } | null;
  /** One per day with use: `same` = OCTO already has exactly this, `replaces` = other entries for that day. */
  used: { dateKey: string; qty: number; note: string | null; same: boolean; replaces: number }[];
  /** One per day with a delivery: `duplicate` = a delivery of this quantity is already logged that day. */
  received: { dateKey: string; qty: number; dealerName: string | null; duplicate: boolean }[];
  /** Stock of this material now, and after saving the page. */
  before: number;
  after: number;
  /** The last balance written on the page, if any. */
  lastWritten: number | null;
}

export interface UseResult {
  batchId: string;
  lines: { key: string; material: string; qty: number; unit: string }[];
}

/**
 * Site stock: opening + delivered + transferred in − transferred out − used (+ register
 * adjustments). An opening balance restarts the count from its day, so a register page's
 * "O.B." can't double count deliveries logged before it.
 */
export abstract class StockService {
  /** Stock of every material the site has seen, biggest first. */
  abstract levels(companyId: Types.ObjectId, siteId: Types.ObjectId): Promise<StockLevel[]>;
  /** What saving this draft page would write, and the stock before and after. */
  abstract plan(reg: StockRegister): Promise<RegisterPlan>;
  /**
   * Saves a draft page: opening, daily use (replacing other entries of those days) and new
   * deliveries (waiting on a dealer). `matchWritten` adds an adjustment so the stock equals
   * the page's last balance. Null if the page was already saved (a double tap).
   */
  abstract saveRegister(reg: StockRegister, matchWritten: boolean): Promise<{ plan: RegisterPlan; receiptIds: string[] } | null>;
  /** Use typed in chat ("aaj 50 bori cement laga"), on `dateKey`. */
  abstract recordUse(companyId: Types.ObjectId, siteId: Types.ObjectId, userId: Types.ObjectId, items: MaterialItem[], dateKey: string): Promise<UseResult>;
  /** Takes back a chat batch or a whole register page (its deliveries too, unless confirmed). */
  abstract undo(companyId: Types.ObjectId, batchId: string): Promise<boolean>;
}
