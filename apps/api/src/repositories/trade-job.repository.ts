import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { TradeJob } from '../schemas';
import { BaseRepository } from './base.repository';

type Ref = string;

/** Work and payout requests from trades (plumber, thekedar), verified by the owner or supervisor. */
@Injectable()
export class TradeJobRepository extends BaseRepository<TradeJob> {
  constructor(@InjectModel('TradeJob') model: Model<TradeJob>) {
    super(model);
  }

  inCompany(companyId: Ref, id: Ref) {
    return this.one(this.model.findOne({ _id: id, companyId }).lean());
  }

  update(companyId: Ref, id: Ref, $set: Partial<TradeJob>) {
    return this.model.updateOne({ _id: id, companyId }, { $set });
  }

  /** A trade's jobs, latest first. */
  ofTrade(companyId: Ref, tradeId: Ref) {
    return this.many(this.model.find({ companyId, tradeId }).sort({ createdAt: -1 }).lean());
  }

  /** A trade's paid jobs (how much advance each payout absorbed). */
  paidOf(companyId: Ref, tradeId: Ref) {
    return this.many<Pick<TradeJob, 'id' | 'advanceDeducted'>>(this.model.find({ companyId, tradeId, status: 'PAID' }, { advanceDeducted: 1 }).lean());
  }

  /** Jobs waiting for a check or for payment. */
  open(companyId: Ref) {
    return this.many(this.model.find({ companyId, status: { $in: ['PENDING_VERIFY', 'VERIFIED'] } }).lean());
  }

  /** Jobs waiting for a check (on these sites, if given). */
  toVerifyCount(companyId: Ref, siteIds?: Ref[]) {
    return this.model.countDocuments({ companyId, ...(siteIds ? { siteId: { $in: siteIds } } : {}), status: 'PENDING_VERIFY' });
  }

  /** Jobs on these sites raised in [start, end), latest first. */
  onSites(companyId: Ref, siteIds: Ref[], start: Date, end: Date) {
    return this.many(
      this.model
        .find({ companyId, siteId: { $in: siteIds }, createdAt: { $gte: start, $lt: end } })
        .sort({ createdAt: -1 })
        .lean(),
    );
  }
}
