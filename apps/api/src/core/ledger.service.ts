import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { randomUUID } from 'crypto';
import { Model, Types } from 'mongoose';
import { ExpenseItem } from '../common/types';
import { round2 } from '../common/util';
import { LedgerEntry } from '../schemas';
import { EventsService } from './events.service';

type Oid = Types.ObjectId;

/**
 * The money ledger. Every user action creates a *group* of entries (one voice note with
 * labour + diesel = one group of two). Undo/correct/move work on whole groups and never
 * mutate an amount: they mark the old group REVERSED and write a new one.
 */
@Injectable()
export class LedgerService {
  constructor(
    @InjectModel('LedgerEntry') readonly entries: Model<LedgerEntry>,
    private readonly events: EventsService,
  ) {}

  /** Tells listeners (site budgets) that money on these sites changed. */
  private changed(companyId: Oid, siteIds: Oid[]) {
    const unique = [...new Map(siteIds.map((s) => [String(s), s])).values()];
    if (unique.length) this.events.spend.next({ companyId, siteIds: unique });
  }

  async creditImprest(p: {
    companyId: Oid;
    siteId: Oid;
    holderId: Oid;
    amount: number;
    createdBy: Oid;
    sourceMessageId?: Oid | null;
  }) {
    const groupId = randomUUID();
    await this.entries.create({
      companyId: p.companyId,
      siteId: p.siteId,
      groupId,
      kind: 'IMPREST',
      mode: 'CASH',
      holderId: p.holderId,
      amount: round2(p.amount),
      createdBy: p.createdBy,
      sourceMessageId: p.sourceMessageId ?? null,
    });
    return groupId;
  }

  async recordExpenses(p: {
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
  }) {
    const groupId = randomUUID();
    await this.entries.insertMany(
      p.items.map((it) => ({
        companyId: p.companyId,
        siteId: p.siteId,
        groupId,
        kind: 'EXPENSE',
        mode: p.mode,
        holderId: p.mode === 'CASH' ? (p.holderId ?? null) : null,
        category: it.category,
        item: it.item,
        qty: it.qty ?? null,
        unit: it.unit ?? null,
        amount: round2(it.amount),
        paidTo: it.paidTo ?? p.paidTo ?? null,
        createdBy: p.createdBy,
        sourceMessageId: p.sourceMessageId ?? null,
        mediaIds: p.mediaIds ?? [],
        upiPaymentId: p.upiPaymentId ?? null,
        flags: p.flags ?? [],
        replacesGroupId: p.replacesGroupId ?? null,
        occurredAt: p.occurredAt ?? new Date(),
      })),
    );
    this.changed(p.companyId, [p.siteId]);
    return groupId;
  }

  group(companyId: Oid, groupId: string) {
    return this.entries.find({ companyId, groupId }).sort({ _id: 1 }).lean();
  }

  async reverseGroup(companyId: Oid, groupId: string, reason: string) {
    const sites = await this.entries.distinct('siteId', { companyId, groupId, status: 'ACTIVE', kind: 'EXPENSE' });
    const res = await this.entries.updateMany(
      { companyId, groupId, status: 'ACTIVE' },
      { $set: { status: 'REVERSED', reversedAt: new Date(), reversedReason: reason } },
    );
    if (res.modifiedCount) this.changed(companyId, sites as Oid[]);
    return res.modifiedCount;
  }

  /** Re-issues a group with changes (amount fix or site move). Returns the new group id. */
  async reissue(companyId: Oid, groupId: string, reason: string, change: (e: LedgerEntry) => Partial<LedgerEntry>) {
    const old = await this.entries.find({ companyId, groupId, status: 'ACTIVE' }).lean();
    if (!old.length) return null;
    await this.reverseGroup(companyId, groupId, reason);
    const newGroup = randomUUID();
    await this.entries.insertMany(
      old.map((e: any) => {
        const { _id, createdAt, updatedAt, status, reversedAt, reversedReason, ...rest } = e;
        return { ...rest, ...change(e), groupId: newGroup, replacesGroupId: groupId };
      }),
    );
    this.changed(companyId, old.flatMap((e) => [e.siteId, change(e).siteId ?? e.siteId]));
    return newGroup;
  }

  /** Cash left with an engineer for a site = imprest given − cash spent. */
  async walletBalance(companyId: Oid, holderId: Oid, siteId: Oid) {
    const [r] = await this.entries.aggregate([
      { $match: { companyId, holderId, siteId, status: 'ACTIVE', mode: 'CASH' } },
      {
        $group: {
          _id: null,
          credit: { $sum: { $cond: [{ $eq: ['$kind', 'IMPREST'] }, '$amount', 0] } },
          debit: { $sum: { $cond: [{ $eq: ['$kind', 'EXPENSE'] }, '$amount', 0] } },
        },
      },
    ]);
    return { given: r?.credit ?? 0, spent: r?.debit ?? 0, balance: round2((r?.credit ?? 0) - (r?.debit ?? 0)) };
  }

  /** All wallets (engineer × site) for a company. */
  async wallets(companyId: Oid) {
    return this.entries.aggregate([
      { $match: { companyId, status: 'ACTIVE', mode: 'CASH', holderId: { $ne: null } } },
      {
        $group: {
          _id: { holderId: '$holderId', siteId: '$siteId' },
          given: { $sum: { $cond: [{ $eq: ['$kind', 'IMPREST'] }, '$amount', 0] } },
          spent: { $sum: { $cond: [{ $eq: ['$kind', 'EXPENSE'] }, '$amount', 0] } },
        },
      },
      { $project: { _id: 0, holderId: '$_id.holderId', siteId: '$_id.siteId', given: 1, spent: 1, balance: { $subtract: ['$given', '$spent'] } } },
    ]);
  }

  /** Average unit rate for an item over past entries (for the rate-spike check). */
  async pastUnitRate(companyId: Oid, category: string, itemRegex: RegExp, excludeGroup: string) {
    const rows = await this.entries
      .find({ companyId, kind: 'EXPENSE', status: 'ACTIVE', category, item: itemRegex, qty: { $gt: 0 }, groupId: { $ne: excludeGroup } })
      .sort({ occurredAt: -1 })
      .limit(10)
      .lean();
    if (rows.length < 2) return null;
    const rates = rows.map((r) => r.amount / (r.qty as number));
    return { avg: rates.reduce((a, b) => a + b, 0) / rates.length, n: rates.length };
  }
}
