import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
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
    return this.model
      .find(status ? { status } : {})
      .sort({ createdAt: -1 })
      .limit(1000)
      .lean();
  }

  /** Sets fields and appends timeline entries in one write; null if the lead is gone. */
  apply(id: Types.ObjectId, $set: Partial<Lead>, activity: LeadActivity[] = []) {
    return this.model.findByIdAndUpdate(id, { $set, ...(activity.length ? { $push: { activity: { $each: activity } } } : {}) }, { new: true }).lean();
  }
}
