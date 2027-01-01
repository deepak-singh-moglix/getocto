import { Wallet } from '../repositories';
import { ExpenseItem } from '../common/types';
import { LedgerEntry } from '../schemas';

type Oid = string;

/** One saved expense (a group of lines), summed. */
export interface ExpenseGroup {
  groupId: string;
  total: number;
  items: string[];
  at: Date;
}

/**
 * The money ledger. Every user action creates a *group* of entries (one voice note with
 * labour + diesel = one group of two). Undo/correct/move work on whole groups and never
 * mutate an amount: they mark the old group REVERSED and write a new one.
 */
export abstract class LedgerService {
  abstract creditImprest(p: { companyId: Oid; siteId: Oid; holderId: Oid; amount: number; createdBy: Oid; sourceMessageId?: Oid | null }): Promise<string>;
  abstract recordExpenses(p: {
    companyId: Oid;
    siteId: Oid;
    items: ExpenseItem[];
    mode: 'CASH' | 'UPI';
    /** Whose cash wallet is debited (CASH mode). Null = owner's own pocket. */
    holderId?: Oid | null;
    createdBy: Oid;
    paidTo?: string | null;
    sourceMessageId?: Oid | null;
    mediaIds?: Oid[];
    upiPaymentId?: Oid | null;
    flags?: string[];
    replacesGroupId?: string | null;
    occurredAt?: Date;
  }): Promise<string>;
  abstract group(companyId: Oid, groupId: string): Promise<LedgerEntry[]>;
  /** One person's active expense entries on a site since a time, newest first: what they already logged. */
  abstract recentGroups(companyId: Oid, createdBy: Oid, siteId: Oid, since: Date): Promise<ExpenseGroup[]>;
  /** A live cash expense on the site that IST day with this amount (one line or the whole entry): maybe the same spend as a UPI. */
  abstract cashTwin(companyId: Oid, siteId: Oid, amount: number, day: Date): Promise<ExpenseGroup | null>;
  /** Whether a group still has active lines (a payment not undone). */
  abstract isGroupActive(companyId: Oid, groupId: string): Promise<boolean>;
  /** Marks a whole group (the fraud shield: DUPLICATE_IMAGE, RATE_SPIKE). */
  abstract flagGroup(companyId: Oid, groupId: string, flag: string): Promise<void>;
  abstract unflagGroup(companyId: Oid, groupId: string, flags: string[]): Promise<void>;
  abstract reverseGroup(companyId: Oid, groupId: string, reason: string): Promise<number>;
  /** Re-issues a group with changes (amount fix or site move). Returns the new group id. */
  abstract reissue(companyId: Oid, groupId: string, reason: string, change: (e: LedgerEntry) => Partial<LedgerEntry>): Promise<string | null>;
  /** Cash left with an engineer for a site = imprest given − cash spent. */
  abstract walletBalance(
    companyId: Oid,
    holderId: Oid,
    siteId: Oid,
  ): Promise<{
    given: number;
    spent: number;
    balance: number;
  }>;
  /** All wallets (engineer × site) for a company, or for one engineer. */
  abstract wallets(companyId: Oid, holderId?: Oid): Promise<Wallet[]>;
  /** Average unit rate for an item over past entries (for the rate-spike check). */
  abstract pastUnitRate(
    companyId: Oid,
    category: string,
    itemRegex: RegExp,
    excludeGroup: string,
  ): Promise<{
    avg: number;
    n: number;
  } | null>;
}
