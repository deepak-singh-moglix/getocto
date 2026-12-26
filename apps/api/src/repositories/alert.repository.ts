import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ANY_COMPANY } from '../core/tenancy';
import { Alert } from '../schemas';
import { BaseRepository } from './base.repository';

type Ref = string;

/** Owner alerts: fraud shield (duplicate bill, rate spike), budgets. */
@Injectable()
export class AlertRepository extends BaseRepository<Alert> {
  constructor(@InjectModel('Alert') model: Model<Alert>) {
    super(model);
  }

  inCompany(companyId: Ref, id: Ref) {
    return this.one(this.model.findOne({ _id: id, companyId }).lean());
  }

  /** Closes an alert (APPROVED / REJECTED); returns it after. */
  resolve(companyId: Ref, id: Ref, status: Alert['status']) {
    return this.one(this.model.findOneAndUpdate({ _id: id, companyId }, { $set: { status, resolvedAt: new Date() } }, { new: true }).lean());
  }

  /** Latest alerts of a company; `openOnly` leaves out resolved ones. */
  latest(companyId: Ref, limit: number, openOnly = false) {
    return this.many(
      this.model
        .find({ companyId, ...(openOnly ? { status: 'OPEN' } : {}) })
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean(),
    );
  }

  /** Alerts raised in [start, end), oldest first. */
  between(companyId: Ref, start: Date, end: Date) {
    return this.many(
      this.model
        .find({ companyId, createdAt: { $gte: start, $lt: end } })
        .sort({ createdAt: 1 })
        .lean(),
    );
  }

  /* Platform admin (every company). */

  countOpenAll() {
    return this.model.countDocuments({ status: 'OPEN' }).setOptions(ANY_COMPANY);
  }

  latestAll(limit: number) {
    return this.many(this.model.find().setOptions(ANY_COMPANY).sort({ createdAt: -1 }).limit(limit).lean());
  }

  async openCountByCompany(): Promise<{ companyId: string; n: number }[]> {
    const rows = await this.model
      .aggregate<{ _id: unknown; n: number }>([{ $match: { status: 'OPEN' } }, { $group: { _id: '$companyId', n: { $sum: 1 } } }])
      .option(ANY_COMPANY);
    return rows.map(({ _id, n }) => ({ companyId: String(_id), n }));
  }
}
