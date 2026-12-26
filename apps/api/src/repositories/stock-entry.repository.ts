import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { StockEntry } from '../schemas';
import { BaseRepository } from './base.repository';

type Ref = string;

/** Opening stock, daily use and register adjustments, per site and material. */
@Injectable()
export class StockEntryRepository extends BaseRepository<StockEntry> {
  constructor(@InjectModel('StockEntry') model: Model<StockEntry>) {
    super(model);
  }

  /** A site's active entries, for one material if `key` is given, oldest day first. */
  activeOfSite(companyId: Ref, siteId: Ref, key?: string) {
    return this.many(
      this.model
        .find({ companyId, siteId, status: 'ACTIVE', ...(key ? { key } : {}) })
        .sort({ dateKey: 1, createdAt: 1 })
        .lean(),
    );
  }

  /** Active use entries of one material on one day (a register page replaces them). */
  usedOnDay(companyId: Ref, siteId: Ref, key: string, dateKey: string) {
    return this.many(this.model.find({ companyId, siteId, key, dateKey, kind: 'USED', status: 'ACTIVE' }).lean());
  }

  ofBatch(companyId: Ref, batchId: Ref) {
    return this.many(this.model.find({ companyId, batchId }).lean());
  }

  /** Takes a batch out of the stock; entries it had replaced count again. */
  async undoBatch(companyId: Ref, batchId: Ref) {
    const res = await this.model.updateMany({ companyId, batchId, status: 'ACTIVE' }, { $set: { status: 'UNDONE' } });
    await this.model.updateMany({ companyId, replacedBy: batchId }, { $set: { status: 'ACTIVE', replacedBy: null } });
    return res.modifiedCount;
  }

  /** Entries a register page stands in for. */
  replace(companyId: Ref, ids: Ref[], batchId: Ref) {
    return this.model.updateMany({ companyId, _id: { $in: ids }, status: 'ACTIVE' }, { $set: { status: 'UNDONE', replacedBy: batchId } });
  }
}
