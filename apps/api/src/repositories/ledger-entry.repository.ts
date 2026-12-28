import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ANY_COMPANY } from '../core/tenancy';
import { ExpenseCategory } from '../common/types';
import { LedgerEntry } from '../schemas';
import { BaseRepository } from './base.repository';
import { groupRows, oid, oids } from './record';

type Ref = string;
/** A Mongo filter (built here, so callers never write one). */
type Filter = Record<string, any>;

/** Which ledger lines to read. Unset fields don't filter; only ACTIVE lines unless `status` says otherwise. */
export interface EntryQuery {
  kind?: 'EXPENSE' | 'IMPREST';
  /** Only these sites. */
  siteIds?: Ref[];
  /** occurredAt in [from, to). */
  from?: Date | null;
  to?: Date | null;
  /** One category; otherwise `excludePersonal` drops the owner's PERSONAL spend. */
  category?: ExpenseCategory | null;
  excludePersonal?: boolean;
  mode?: 'CASH' | 'UPI';
  holderId?: Ref;
  createdBy?: Ref;
  /** Lines this person made or holds the cash for (a supervisor's own lines). */
  madeOrHeldBy?: Ref;
  /** Lines naming someone: paidTo or item match, or paid through one of these UPI payments. */
  naming?: { re: RegExp; inItem?: boolean; upiPaymentIds?: Ref[] };
  item?: RegExp;
  /** Items not matching this (e.g. trade payouts). */
  itemNot?: RegExp;
  /** Only lines with a photo (bill, parchi, screenshot). */
  withMedia?: boolean;
  status?: 'ACTIVE' | 'ANY';
}

export interface EntryOrder {
  sort?: 'newest' | 'oldest' | 'created';
  limit?: number;
}

/** Spend grouped by site and category: all time, since `month`, since `today`, and the latest line. */
export interface SiteCategorySpend {
  siteId: string;
  category: ExpenseCategory;
  all: number;
  month: number;
  today: number;
  last: Date;
}

export interface Wallet {
  holderId: string;
  siteId: string;
  given: number;
  spent: number;
  balance: number;
}

/**
 * The money ledger. A user action writes a group of lines; undo and fixes reverse whole groups
 * (LedgerService holds those rules). Every read names the company.
 */
@Injectable()
export class LedgerEntryRepository extends BaseRepository<LedgerEntry> {
  constructor(@InjectModel('LedgerEntry') model: Model<LedgerEntry>) {
    super(model);
  }

  /** The Mongo filter for a query (kept here so the shape of a ledger line stays in one file). */
  private filter(companyId: Ref, q: EntryQuery): Filter {
    const f: Filter = { companyId };
    if (q.status !== 'ANY') f.status = 'ACTIVE';
    if (q.kind) f.kind = q.kind;
    if (q.siteIds) f.siteId = { $in: q.siteIds };
    if (q.from || q.to) f.occurredAt = { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lt: q.to } : {}) };
    if (q.category) f.category = q.category;
    else if (q.excludePersonal) f.category = { $ne: 'PERSONAL' };
    if (q.mode) f.mode = q.mode;
    if (q.holderId) f.holderId = q.holderId;
    if (q.createdBy) f.createdBy = q.createdBy;
    if (q.item && q.itemNot) f.item = { $regex: q.item, $not: q.itemNot };
    else if (q.item) f.item = q.item;
    else if (q.itemNot) f.item = { $not: q.itemNot };
    if (q.withMedia) f['mediaIds.0'] = { $exists: true };
    const or: Filter[][] = [];
    if (q.madeOrHeldBy) or.push([{ createdBy: q.madeOrHeldBy }, { holderId: q.madeOrHeldBy }]);
    if (q.naming)
      or.push([
        { paidTo: q.naming.re },
        ...(q.naming.inItem === false ? [] : [{ item: q.naming.re }]),
        ...(q.naming.upiPaymentIds?.length ? [{ upiPaymentId: { $in: q.naming.upiPaymentIds } }] : []),
      ]);
    if (or.length === 1) f.$or = or[0];
    else if (or.length) f.$and = or.map(($or) => ({ $or }));
    return f;
  }

  /** Ledger lines matching the query (newest first by default). */
  search(companyId: Ref, q: EntryQuery = {}, o: EntryOrder = {}) {
    const sort: Record<string, 1 | -1> = o.sort === 'oldest' ? { occurredAt: 1 } : o.sort === 'created' ? { createdAt: -1 } : { occurredAt: -1 };
    const query = this.model.find(this.filter(companyId, q)).sort(sort);
    if (o.limit) query.limit(o.limit);
    return query.lean();
  }

  /** The earliest line matching the query. */
  first(companyId: Ref, q: EntryQuery) {
    return this.one(this.model.findOne(this.filter(companyId, q), { occurredAt: 1, amount: 1, item: 1 }).sort({ occurredAt: 1 }).lean());
  }

  /* Groups: one user action. */

  /** Every line of a group, reversed ones too, in the order written. */
  group(companyId: Ref, groupId: string) {
    return this.many(this.model.find({ companyId, groupId }).sort({ _id: 1 }).lean());
  }

  activeInGroup(companyId: Ref, groupId: string) {
    return this.many(this.model.find({ companyId, groupId, status: 'ACTIVE' }).lean());
  }

  async isGroupActive(companyId: Ref, groupId: string): Promise<boolean> {
    return !!(await this.model.exists({ companyId, groupId, status: 'ACTIVE' }));
  }

  /** Sites whose spend a group's active expense lines count toward. */
  async expenseSitesOfGroup(companyId: Ref, groupId: string): Promise<string[]> {
    return (await this.model.distinct('siteId', { companyId, groupId, status: 'ACTIVE', kind: 'EXPENSE' })).map(String);
  }

  /** Marks a group's active lines REVERSED; returns how many changed. */
  async reverseGroup(companyId: Ref, groupId: string, reason: string): Promise<number> {
    const r = await this.model.updateMany(
      { companyId, groupId, status: 'ACTIVE' },
      { $set: { status: 'REVERSED', reversedAt: new Date(), reversedReason: reason } },
    );
    return r.modifiedCount;
  }

  flagGroup(companyId: Ref, groupId: string, flag: string) {
    return this.model.updateMany({ companyId, groupId }, { $addToSet: { flags: flag } });
  }

  unflagGroup(companyId: Ref, groupId: string, flags: string[]) {
    return this.model.updateMany({ companyId, groupId }, { $pull: { flags: { $in: flags } } });
  }

  /* Totals. */

  /** Cash given to and spent by one engineer on one site. */
  async walletTotals(companyId: Ref, holderId: Ref, siteId: Ref): Promise<{ given: number; spent: number }> {
    const [r] = await this.model.aggregate<{ given: number; spent: number }>([
      { $match: { companyId: oid(companyId), holderId: oid(holderId), siteId: oid(siteId), status: 'ACTIVE', mode: 'CASH' } },
      {
        $group: {
          _id: null,
          given: { $sum: { $cond: [{ $eq: ['$kind', 'IMPREST'] }, '$amount', 0] } },
          spent: { $sum: { $cond: [{ $eq: ['$kind', 'EXPENSE'] }, '$amount', 0] } },
        },
      },
    ]);
    return { given: r?.given ?? 0, spent: r?.spent ?? 0 };
  }

  /** Cash wallets (engineer × site) of the company, or of one engineer. */
  async wallets(companyId: Ref, holderId?: Ref): Promise<Wallet[]> {
    const rows = await this.model.aggregate<{ _id: unknown }>([
      { $match: { companyId: oid(companyId), status: 'ACTIVE', mode: 'CASH', holderId: holderId ? oid(holderId) : { $ne: null } } },
      {
        $group: {
          _id: { holderId: '$holderId', siteId: '$siteId' },
          given: { $sum: { $cond: [{ $eq: ['$kind', 'IMPREST'] }, '$amount', 0] } },
          spent: { $sum: { $cond: [{ $eq: ['$kind', 'EXPENSE'] }, '$amount', 0] } },
        },
      },
      { $project: { _id: { holderId: '$_id.holderId', siteId: '$_id.siteId' }, given: 1, spent: 1, balance: { $subtract: ['$given', '$spent'] } } },
    ]);
    return groupRows<Wallet>(rows);
  }

  /** Expense per category on a site (all time, or since a date). */
  async spendByCategory(companyId: Ref, siteId: Ref, since?: Date): Promise<{ category: ExpenseCategory; amount: number }[]> {
    const rows = await this.model.aggregate<{ _id: unknown }>([
      { $match: { companyId: oid(companyId), siteId: oid(siteId), kind: 'EXPENSE', status: 'ACTIVE', ...(since ? { occurredAt: { $gte: since } } : {}) } },
      { $group: { _id: '$category', amount: { $sum: '$amount' } } },
    ]);
    return groupRows(rows, 'category');
  }

  /** Site spend (PERSONAL left out) per site and category; `siteIds` unset = every site. */
  async spendBySiteCategory(companyId: Ref, month: Date, today: Date, siteIds?: Ref[]): Promise<SiteCategorySpend[]> {
    const rows = await this.model.aggregate<{ _id: unknown }>([
      {
        $match: {
          companyId: oid(companyId),
          ...(siteIds ? { siteId: { $in: oids(siteIds) } } : {}),
          kind: 'EXPENSE',
          status: 'ACTIVE',
          category: { $ne: 'PERSONAL' },
        },
      },
      {
        $group: {
          _id: { siteId: '$siteId', category: '$category' },
          all: { $sum: '$amount' },
          month: { $sum: { $cond: [{ $gte: ['$occurredAt', month] }, '$amount', 0] } },
          today: { $sum: { $cond: [{ $gte: ['$occurredAt', today] }, '$amount', 0] } },
          last: { $max: '$occurredAt' },
        },
      },
    ]);
    return groupRows<SiteCategorySpend>(rows);
  }

  /** Site spend in [start, end) per site, category and mode (portal overview). */
  async spendBreakdown(
    companyId: Ref,
    siteIds: Ref[],
    start: Date,
    end: Date,
  ): Promise<{ siteId: string; category: ExpenseCategory; mode: 'CASH' | 'UPI'; amount: number; n: number }[]> {
    const rows = await this.model.aggregate<{ _id: unknown }>([
      {
        $match: {
          companyId: oid(companyId),
          siteId: { $in: oids(siteIds) },
          kind: 'EXPENSE',
          status: 'ACTIVE',
          category: { $ne: 'PERSONAL' },
          occurredAt: { $gte: start, $lt: end },
        },
      },
      { $group: { _id: { siteId: '$siteId', category: '$category', mode: '$mode' }, amount: { $sum: '$amount' }, n: { $sum: 1 } } },
    ]);
    return groupRows(rows);
  }

  /** Site spend in [start, end) per IST day and site. */
  async dailySpend(companyId: Ref, siteIds: Ref[], start: Date, end: Date): Promise<{ day: string; siteId: string; amount: number }[]> {
    const rows = await this.model.aggregate<{ _id: unknown }>([
      {
        $match: {
          companyId: oid(companyId),
          siteId: { $in: oids(siteIds) },
          kind: 'EXPENSE',
          status: 'ACTIVE',
          category: { $ne: 'PERSONAL' },
          occurredAt: { $gte: start, $lt: end },
        },
      },
      {
        $group: {
          _id: { day: { $dateToString: { format: '%Y-%m-%d', date: '$occurredAt', timezone: 'Asia/Kolkata' } }, siteId: '$siteId' },
          amount: { $sum: '$amount' },
        },
      },
    ]);
    return groupRows(rows);
  }

  /** Cash handed to engineers in [start, end) per site. */
  async imprestBySite(companyId: Ref, siteIds: Ref[], start: Date, end: Date): Promise<{ siteId: string; amount: number }[]> {
    const rows = await this.model.aggregate<{ _id: unknown }>([
      { $match: { companyId: oid(companyId), siteId: { $in: oids(siteIds) }, kind: 'IMPREST', status: 'ACTIVE', occurredAt: { $gte: start, $lt: end } } },
      { $group: { _id: '$siteId', amount: { $sum: '$amount' } } },
    ]);
    return groupRows(rows, 'siteId');
  }

  /** The last few lines of an item with a quantity, outside one group (for the rate-spike check). */
  recentRated(companyId: Ref, category: string, item: RegExp, excludeGroup: string, limit = 10) {
    return this.many(
      this.model
        .find({ companyId, kind: 'EXPENSE', status: 'ACTIVE', category, item, qty: { $gt: 0 }, groupId: { $ne: excludeGroup } })
        .sort({ occurredAt: -1 })
        .limit(limit)
        .lean(),
    );
  }

  /* Platform admin (every company). */

  /** Site spend per company: all time and since `from`. */
  async spendByCompany(from: Date): Promise<{ companyId: string; all: number; period: number; entries: number }[]> {
    const rows = await this.model
      .aggregate<{ _id: unknown }>([
        { $match: { kind: 'EXPENSE', status: 'ACTIVE', category: { $ne: 'PERSONAL' } } },
        {
          $group: {
            _id: '$companyId',
            all: { $sum: '$amount' },
            period: { $sum: { $cond: [{ $gte: ['$occurredAt', from] }, '$amount', 0] } },
            entries: { $sum: 1 },
          },
        },
      ])
      .option(ANY_COMPANY);
    return groupRows(rows, 'companyId');
  }
}
