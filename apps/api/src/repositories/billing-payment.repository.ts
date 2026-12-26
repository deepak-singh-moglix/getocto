import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ANY_COMPANY } from '../core/tenancy';
import { BillingPayment, Invoice } from '../schemas';
import { BaseRepository } from './base.repository';

type Ref = string;
export type PaymentRecord = Omit<BillingPayment, 'id' | 'createdAt'>;

/** Subscription charges, captured and failed. */
@Injectable()
export class BillingPaymentRepository extends BaseRepository<BillingPayment> {
  constructor(@InjectModel('BillingPayment') model: Model<BillingPayment>) {
    super(model);
  }

  /** Saves a charge once per Razorpay payment id; a repeat updates its status. */
  record(companyId: Ref, p: PaymentRecord) {
    return this.one(this.model.findOneAndUpdate({ companyId, razorpayPaymentId: p.razorpayPaymentId }, { $set: p }, { upsert: true, new: true }).lean());
  }

  byId(companyId: Ref, id: Ref) {
    return this.one(this.model.findOne({ _id: id, companyId }).lean());
  }

  /** Puts an invoice on a payment that has none yet; null when it already had one. */
  setInvoice(companyId: Ref, id: Ref, invoice: Invoice) {
    return this.one(this.model.findOneAndUpdate({ _id: id, companyId, status: 'captured', invoice: null }, { $set: { invoice } }, { new: true }).lean());
  }

  /** Newest first. */
  latest(companyId: Ref, limit: number) {
    return this.many(this.model.find({ companyId }).sort({ createdAt: -1 }).limit(limit).lean());
  }

  /* Platform admin (every company). */

  /** Per company: money captured and the last capture. */
  async totalsByCompanyAnyCompany(): Promise<{ companyId: string; total: number; last: Date }[]> {
    const rows = await this.model
      .aggregate<{ _id: unknown; total: number; last: Date }>([
        { $match: { status: 'captured' } },
        { $group: { _id: '$companyId', total: { $sum: '$amount' }, last: { $max: '$createdAt' } } },
      ])
      .option(ANY_COMPANY);
    return rows.map(({ _id, ...r }) => ({ companyId: String(_id), ...r }));
  }
}
