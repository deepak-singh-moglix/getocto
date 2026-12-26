import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Coupon } from '../schemas';
import { BaseRepository } from './base.repository';

type Ref = string;

/** Coupons (platform data, no companyId; `companyIds` limits who may use one). */
@Injectable()
export class CouponRepository extends BaseRepository<Coupon> {
  constructor(@InjectModel('Coupon') model: Model<Coupon>) {
    super(model);
  }

  byCode(code: string) {
    return this.one(this.model.findOne({ code: code.trim().toUpperCase() }).lean());
  }

  byId(id: Ref) {
    return this.one(this.model.findById(id).lean());
  }

  byIds(ids: Ref[]) {
    return this.many(this.model.find({ _id: { $in: ids } }).lean());
  }

  /** Newest first. */
  all() {
    return this.many(this.model.find().sort({ createdAt: -1 }).lean());
  }

  setActive(id: Ref, active: boolean) {
    return this.one(this.model.findOneAndUpdate({ _id: id }, { $set: { active } }, { new: true }).lean());
  }

  /** Takes one use, only while uses are left; null when it ran out first. */
  claimUse(id: Ref) {
    return this.one(
      this.model
        .findOneAndUpdate(
          { _id: id, active: true, $or: [{ maxRedemptions: null }, { $expr: { $lt: ['$redeemed', '$maxRedemptions'] } }] },
          { $inc: { redeemed: 1 } },
          { new: true },
        )
        .lean(),
    );
  }

  /** Gives a use back (the redemption could not be saved). */
  releaseUse(id: Ref) {
    return this.model.updateOne({ _id: id, redeemed: { $gt: 0 } }, { $inc: { redeemed: -1 } });
  }
}
