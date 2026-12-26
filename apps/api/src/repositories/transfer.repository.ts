import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Transfer } from '../schemas';
import { BaseRepository } from './base.repository';

type Ref = string;

/** Material moved from one site to another, confirmed by the receiving site. */
@Injectable()
export class TransferRepository extends BaseRepository<Transfer> {
  constructor(@InjectModel('Transfer') model: Model<Transfer>) {
    super(model);
  }

  inCompany(companyId: Ref, id: Ref) {
    return this.one(this.model.findOne({ _id: id, companyId }).lean());
  }

  update(companyId: Ref, id: Ref, $set: Partial<Transfer>) {
    return this.model.updateOne({ _id: id, companyId }, { $set });
  }

  /** Transfers into or out of a site (raised in [start, end) if given), latest first. */
  ofSite(companyId: Ref, siteId: Ref, start?: Date, end?: Date) {
    return this.many(
      this.model
        .find({ companyId, $or: [{ fromSiteId: siteId }, { toSiteId: siteId }], ...(start && end ? { createdAt: { $gte: start, $lt: end } } : {}) })
        .sort({ createdAt: -1 })
        .lean(),
    );
  }
}
