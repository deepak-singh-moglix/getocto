import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Plan } from '../schemas';
import { BaseRepository } from './base.repository';

/** What OCTO's plan is when nobody has set it yet (₹999 + GST, 21-day trial); the admin console changes it. */
export const PLAN_DEFAULTS = { code: 'standard', name: 'OCTO Monthly', amount: 999, gstPercent: 18, trialDays: 21, graceDays: 7 } as const;

type PlanPatch = Partial<Pick<Plan, 'name' | 'amount' | 'gstPercent' | 'trialDays' | 'graceDays' | 'seller'>>;

/** OCTO's prices (platform data, no companyId). */
@Injectable()
export class PlanRepository extends BaseRepository<Plan> {
  constructor(@InjectModel('Plan') model: Model<Plan>) {
    super(model);
  }

  /** The plan everyone is on; made with the defaults the first time (that moment is the billing launch). */
  async standard(): Promise<Plan> {
    const { code, ...rest } = PLAN_DEFAULTS;
    return (await this.one(
      this.model.findOneAndUpdate({ code }, { $setOnInsert: { code, ...rest, launchedAt: new Date(), razorpayPlans: [] } }, { upsert: true, new: true }).lean(),
    ))!;
  }

  update(id: string, patch: PlanPatch) {
    return this.one(this.model.findOneAndUpdate({ _id: id }, { $set: patch }, { new: true }).lean());
  }

  /** The next invoice number of a financial year ("2026-27" → 1, 2, 3…), taken atomically. */
  async nextInvoiceSeq(id: string, fy: string): Promise<number> {
    const p = await this.model.findOneAndUpdate({ _id: id }, { $inc: { [`invoiceSeq.${fy}`]: 1 } }, { new: true }).lean();
    return Number(p?.invoiceSeq?.[fy] ?? 0);
  }

  /** Remembers the Razorpay plan made for one amount. */
  addRazorpayPlan(id: string, amount: number, planId: string) {
    return this.model.updateOne({ _id: id, 'razorpayPlans.amount': { $ne: amount } }, { $push: { razorpayPlans: { amount, planId } } });
  }
}
