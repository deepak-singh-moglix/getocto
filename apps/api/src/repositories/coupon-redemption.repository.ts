import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { CouponRedemption } from '../schemas';
import { BaseRepository } from './base.repository';

type Ref = string;

/** Which company used which coupon. */
@Injectable()
export class CouponRedemptionRepository extends BaseRepository<CouponRedemption> {
  constructor(@InjectModel('CouponRedemption') model: Model<CouponRedemption>) {
    super(model);
  }

  async used(companyId: Ref, couponId: Ref): Promise<boolean> {
    return !!(await this.model.exists({ companyId, couponId }));
  }

  ofCompany(companyId: Ref) {
    return this.many(this.model.find({ companyId }).sort({ createdAt: -1 }).lean());
  }
}
