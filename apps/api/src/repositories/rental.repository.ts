import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Rental } from '../schemas';
import { BaseRepository } from './base.repository';

type Ref = string;

/** Hired equipment (shuttering, JCB) charged per day until returned. */
@Injectable()
export class RentalRepository extends BaseRepository<Rental> {
  constructor(@InjectModel('Rental') model: Model<Rental>) {
    super(model);
  }

  /** One rental still out (not returned), or null. */
  outInCompany(companyId: Ref, id: Ref) {
    return this.one(this.model.findOne({ _id: id, companyId, returnedAt: null }).lean());
  }

  /** Rentals still out, on these sites if given. */
  out(companyId: Ref, siteIds?: Ref[]) {
    return this.many(this.model.find({ companyId, returnedAt: null, ...(siteIds ? { siteId: { $in: siteIds } } : {}) }).lean());
  }

  /** A site's rentals still out or returned since `since`. */
  onSiteSince(companyId: Ref, siteId: Ref, since: Date) {
    return this.many(this.model.find({ companyId, siteId, $or: [{ returnedAt: null }, { returnedAt: { $gte: since } }] }).lean());
  }

  update(companyId: Ref, id: Ref, $set: Partial<Rental>) {
    return this.model.updateOne({ _id: id, companyId }, { $set });
  }
}
