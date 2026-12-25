import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ANY_COMPANY } from '../core/tenancy';
import { Subscription } from '../schemas';
import { BaseRepository } from './base.repository';

type Ref = Types.ObjectId | string;
export type SubscriptionPatch = Partial<Omit<Subscription, '_id' | 'companyId' | 'createdAt' | 'updatedAt'>>;

/** Each company's subscription (one per company). */
@Injectable()
export class SubscriptionRepository extends BaseRepository<Subscription> {
  constructor(@InjectModel('Subscription') model: Model<Subscription>) {
    super(model);
  }

  ofCompany(companyId: Ref) {
    return this.model.findOne({ companyId }).lean();
  }

  /** Makes the company's subscription if it has none; returns it either way. */
  ensure(companyId: Ref, fresh: Omit<SubscriptionPatch, never>) {
    return this.model.findOneAndUpdate({ companyId }, { $setOnInsert: { companyId, ...fresh } }, { upsert: true, new: true }).lean() as Promise<Subscription>;
  }

  update(companyId: Ref, patch: SubscriptionPatch) {
    return this.model.findOneAndUpdate({ companyId }, { $set: patch }, { new: true }).lean();
  }

  /** Counts one discounted charge used; returns the subscription after. */
  useDiscountMonth(companyId: Ref) {
    return this.model.findOneAndUpdate({ companyId, discountMonthsLeft: { $gt: 0 } }, { $inc: { discountMonthsLeft: -1 } }, { new: true }).lean();
  }

  /* Platform admin and Razorpay webhooks (every company). */

  allAnyCompany() {
    return this.model.find().setOptions(ANY_COMPANY).lean();
  }

  /** A webhook names the Razorpay subscription, not the company. */
  byRazorpayIdAnyCompany(razorpaySubscriptionId: string) {
    return this.model.findOne({ razorpaySubscriptionId }).setOptions(ANY_COMPANY).lean();
  }
}
