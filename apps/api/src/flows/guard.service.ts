import { Types } from 'mongoose';
import { ExpenseItem } from '../common/types';
import { Alert, Media, User } from '../schemas';
import { FlowRoutes } from './flow-registry';

/**
 * Silent checks that only the owner sees: recycled parchi photos, re-used UTRs and
 * abnormal rate jumps. They never block the supervisor's entry.
 */
export abstract class GuardService {
  abstract routes(): FlowRoutes;
  /**
   * Private alert to the owner. With photos or a ledger entry in refs it carries the
   * fraud-shield buttons: [View Both Photos] [Approve Anyway] [Entry Hatao].
   */
  abstract alertOwner(companyId: Types.ObjectId, kind: Alert['kind'], message: string, refs?: any): Promise<Alert>;
  abstract alert(id: string, companyId: Types.ObjectId): Promise<Alert | null>;
  /** [Approve Anyway]: the owner has looked; the entry stays and the flag is cleared. */
  abstract approve(id: string, by: User): Promise<Alert | null>;
  /** [Entry Hatao]: reverse the flagged ledger entry. */
  abstract reject(id: string, by: User): Promise<Alert | null>;
  /** Returns true if the image looks like one already submitted. */
  abstract checkDuplicateImage(
    m: Media,
    by: User,
    amount?: number,
    ref?: {
      groupId?: string;
      receiptId?: string;
    },
  ): Promise<boolean>;
  /** Flags items whose unit rate is >25% above the recent average for the same item. */
  abstract checkRateSpike(companyId: Types.ObjectId, groupId: string, items: ExpenseItem[], siteName: string): Promise<void>;
}
