import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { CouponRedemption } from '../schemas';
import { BaseRepository } from './base.repository';

type Ref = Types.ObjectId | string;

/** Which company used which coupon. */
@Injectable()
export class CouponRedemptionRepository extends BaseRepository<CouponRedemption> {
  constructor(@InjectModel('CouponRedemption') model: Model<CouponRedemption>) {
    super(model);
  }

  used(companyId: Ref, couponId: Ref) {
    return this.model.exists({ companyId, couponId });
  }

  ofCompany(companyId: Ref) {
    return this.model.find({ companyId }).sort({ createdAt: -1 }).lean();
  }
}
