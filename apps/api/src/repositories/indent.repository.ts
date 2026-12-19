import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Indent } from '../schemas';
import { BaseRepository } from './base.repository';

type Ref = Types.ObjectId | string;

/** Material orders (indents): a supervisor asks, the owner approves, the dealer delivers. */
@Injectable()
export class IndentRepository extends BaseRepository<Indent> {
  constructor(@InjectModel('Indent') model: Model<Indent>) {
    super(model);
  }

  inCompany(companyId: Ref, id: Ref) {
    return this.model.findOne({ _id: id, companyId }).lean();
  }

  /** The indent as an editable document. */
  docInCompany(companyId: Ref, id: Ref) {
    return this.model.findOne({ _id: id, companyId });
  }

  byNumber(companyId: Ref, number: number) {
    return this.model.findOne({ companyId, number }).lean();
  }

  /** How many indents the company has raised (the next number). */
  countOf(companyId: Ref) {
    return this.model.countDocuments({ companyId });
  }

  update(companyId: Ref, id: Ref, $set: Partial<Indent>) {
    return this.model.updateOne({ _id: id, companyId }, { $set });
  }

  /** Marks an indent delivered by this receipt. */
  markDelivered(companyId: Ref, id: Ref, receiptId: Ref) {
    return this.model.updateOne({ _id: id, companyId }, { $set: { status: 'DELIVERED', deliveredAt: new Date() }, $push: { receiptIds: receiptId } });
  }

  /** Ordered and not yet delivered on a site, oldest first. */
  orderedOnSite(companyId: Ref, siteId: Ref) {
    return this.model.find({ companyId, siteId, status: 'ORDERED' }).sort({ createdAt: 1 }).lean();
  }

  /** Indents still in play (waiting, ordered, on hold), latest first. */
  open(companyId: Ref, limit = 20) {
    return this.model
      .find({ companyId, status: { $in: ['PENDING_APPROVAL', 'ORDERED', 'HOLD'] } })
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();
  }

  awaitingApprovalCount(companyId: Ref) {
    return this.model.countDocuments({ companyId, status: 'PENDING_APPROVAL' });
  }

  /** A site's indents raised in [start, end), latest first. */
  onSite(companyId: Ref, siteId: Ref, start: Date, end: Date) {
    return this.model
      .find({ companyId, siteId, createdAt: { $gte: start, $lt: end } })
      .sort({ createdAt: -1 })
      .lean();
  }
}
