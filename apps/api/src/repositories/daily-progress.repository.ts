import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { DailyProgress } from '../schemas';
import { BaseRepository } from './base.repository';

type Ref = string;
type Filter = Record<string, any>;

/** Which progress days to read. Day keys are IST "YYYY-MM-DD". */
export interface ProgressQuery {
  siteIds?: Ref[];
  /** From this day on. */
  fromKey?: string | null;
  /** Up to and including this day. */
  toKey?: string | null;
  /** Before this day. */
  beforeKey?: string | null;
  reportedBy?: Ref;
}

/** What one report adds to a site's day. */
export interface ProgressAdd {
  $set?: Partial<DailyProgress>;
  work?: string[];
  notes?: string[];
  photoIds?: Ref[];
  reportedBy: Ref;
}

/** One record per site per day: work done, labour counts, photos. */
@Injectable()
export class DailyProgressRepository extends BaseRepository<DailyProgress> {
  constructor(@InjectModel('DailyProgress') model: Model<DailyProgress>) {
    super(model);
  }

  /** Adds a report to the site's day (creating the day); returns the day after. */
  add(companyId: Ref, siteId: Ref, dateKey: string, a: ProgressAdd) {
    return this.one(
      this.model
        .findOneAndUpdate(
          { companyId, siteId, dateKey },
          {
            ...(a.$set ? { $set: a.$set } : {}),
            $push: { work: { $each: a.work ?? [] }, notes: { $each: a.notes ?? [] }, photoIds: { $each: a.photoIds ?? [] } },
            $addToSet: { reportedBy: a.reportedBy },
          },
          { upsert: true, returnDocument: 'after' },
        )
        .lean(),
    );
  }

  /** Notes that the evening progress prompt went out for the site's day. */
  markPrompted(companyId: Ref, siteId: Ref, dateKey: string) {
    return this.model.updateOne({ companyId, siteId, dateKey }, { $set: { promptedAt: new Date() } }, { upsert: true });
  }

  /** Progress days matching the query, latest first unless `oldest`. */
  search(companyId: Ref, q: ProgressQuery = {}, o: { oldest?: boolean; limit?: number } = {}) {
    const f: Filter = { companyId };
    if (q.siteIds) f.siteId = { $in: q.siteIds };
    if (q.fromKey || q.toKey || q.beforeKey)
      f.dateKey = { ...(q.fromKey ? { $gte: q.fromKey } : {}), ...(q.toKey ? { $lte: q.toKey } : {}), ...(q.beforeKey ? { $lt: q.beforeKey } : {}) };
    if (q.reportedBy) f.reportedBy = q.reportedBy;
    const query = this.model.find(f).sort({ dateKey: o.oldest ? 1 : -1 });
    if (o.limit) query.limit(o.limit);
    return query.lean();
  }

  /** Every site's progress on one day. */
  onDay(companyId: Ref, dateKey: string) {
    return this.many(this.model.find({ companyId, dateKey }).lean());
  }
}
