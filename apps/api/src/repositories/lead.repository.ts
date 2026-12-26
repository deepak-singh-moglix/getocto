import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Lead, LeadActivity, LeadStatus } from '../schemas';
import { BaseRepository } from './base.repository';

/** Website demo requests and the sales pipeline. Platform-wide: not company-scoped. */
@Injectable()
export class LeadRepository extends BaseRepository<Lead> {
  constructor(@InjectModel('Lead') model: Model<Lead>) {
    super(model);
  }

  /** Newest first, optionally one status only. */
  list(status?: LeadStatus) {
    return this.many(
      this.model
        .find(status ? { status } : {})
        .sort({ createdAt: -1 })
        .limit(1000)
        .lean(),
    );
  }

  /** Sets fields and appends timeline entries in one write; null if the lead is gone. */
  apply(id: string, $set: Partial<Lead>, activity: LeadActivity[] = []) {
    return this.one(this.model.findByIdAndUpdate(id, { $set, ...(activity.length ? { $push: { activity: { $each: activity } } } : {}) }, { new: true }).lean());
  }

  byId(id: string) {
    return this.one(this.model.findById(id).lean());
  }

  /* Platform admin. */

  /** Every lead with its last 20 activities. */
  allWithRecentActivity() {
    return this.many(this.model.find({}, { activity: { $slice: -20 } }).lean());
  }

  /** Leads that became customers (which company each turned into). */
  converted() {
    return this.many<Pick<Lead, 'id' | 'companyId' | 'name' | 'source'>>(
      this.model.find({ companyId: { $ne: null } }, { companyId: 1, name: 1, source: 1 }).lean(),
    );
  }

  /** The lead a company came from. */
  ofCompany(companyId: string) {
    return this.one(this.model.findOne({ companyId }).lean());
  }
}
