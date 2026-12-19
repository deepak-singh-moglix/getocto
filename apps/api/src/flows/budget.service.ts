import { Types } from 'mongoose';
import { BudgetView } from '@octo/shared';
import { ExpenseCategory } from '../common/types';
import { Wire } from '../common/wire';
import { EventsService } from '../core/events.service';
import { Site } from '../schemas';
import { BudgetKey } from './budget';

type Oid = Types.ObjectId;

/**
 * Site budgets: what is set, what is spent against it, and the owner's alerts. Every ledger
 * change (EventsService.spend) re-checks that site: crossing 80% or 100% of a line sends one
 * WhatsApp alert; an undo that drops below a threshold re-arms it.
 */
export abstract class BudgetService {
  /** Waits for budget checks already started (used after recording spend in a flow). */
  abstract settled(): Promise<void>;
  /** Budget vs spend for a site, with when each line runs out at the current speed. Null if no budget. */
  abstract view(site: Pick<Site, '_id' | 'companyId' | 'budget'>, now?: Date): Promise<Wire<BudgetView> | null>;
  /**
   * Sets (or, with 0/null, removes) one budget line. Thresholds already crossed are not alerted
   * again: the owner sees them in the reply.
   */
  abstract setLine(
    site: Site,
    key: BudgetKey,
    amount: number | null,
  ): Promise<{
    lines: {
      key: string | Types.ObjectId | Date;
      label: string | Types.ObjectId | Date;
      budget: number;
      spent: number;
      left: number;
      pct: number;
      projection: {
        perDay: number;
        daysLeft: number | null;
        runsOutOn: string | Types.ObjectId | Date | null;
      };
    }[];
    recentDays: number;
    updatedAt: string | Types.ObjectId | Date | null;
  } | null>;
  /** Replaces the whole budget (the portal form). */
  abstract setAll(
    site: Site,
    total: number | null,
    categories: {
      category: ExpenseCategory;
      amount: number;
    }[],
  ): Promise<{
    lines: {
      key: string | Types.ObjectId | Date;
      label: string | Types.ObjectId | Date;
      budget: number;
      spent: number;
      left: number;
      pct: number;
      projection: {
        perDay: number;
        daysLeft: number | null;
        runsOutOn: string | Types.ObjectId | Date | null;
      };
    }[];
    recentDays: number;
    updatedAt: string | Types.ObjectId | Date | null;
  } | null>;
  /** After money moved on a site: alert newly crossed thresholds, forget ones no longer crossed. */
  abstract check(companyId: Oid, siteId: Oid): Promise<void>;
}
