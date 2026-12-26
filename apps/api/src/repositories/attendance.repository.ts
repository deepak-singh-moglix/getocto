import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Attendance } from '../schemas';
import { BaseRepository } from './base.repository';

type Ref = string;

/** What one haazri report adds to a site's day. */
export interface HaazriMark {
  reportedBy: Ref;
  headCount?: number | null;
  present?: Ref[];
  /** `present` is the whole day's list (Sab aaye / absent taps), not names to add. */
  exact?: boolean;
  mediaId?: Ref | null;
  location?: Attendance['location'];
}

/** One haazri (attendance) record per site per day. Day keys are IST "YYYY-MM-DD". */
@Injectable()
export class AttendanceRepository extends BaseRepository<Attendance> {
  constructor(@InjectModel('Attendance') model: Model<Attendance>) {
    super(model);
  }

  /** Adds a haazri report to the site's day (creating the day); returns the day after. */
  async mark(companyId: Ref, siteId: Ref, dateKey: string, m: HaazriMark): Promise<Attendance> {
    const $set: Record<string, unknown> = { reportedBy: m.reportedBy };
    if (m.headCount) $set.headCount = m.headCount;
    if (m.location) $set.location = m.location;
    if (m.exact) $set.present = m.present ?? [];
    return (await this.one(
      this.model
        .findOneAndUpdate(
          { companyId, siteId, dateKey },
          {
            $set,
            ...(!m.exact && m.present?.length ? { $addToSet: { present: { $each: m.present } } } : {}),
            ...(m.mediaId ? { $push: { mediaIds: m.mediaId } } : {}),
          },
          { upsert: true, new: true },
        )
        .lean(),
    ))!;
  }

  /** Puts the sender's live location on the site's day. */
  setLocation(companyId: Ref, siteId: Ref, dateKey: string, location: Attendance['location'], reportedBy: Ref) {
    return this.model.updateOne({ companyId, siteId, dateKey }, { $set: { location, reportedBy } }, { upsert: true });
  }

  /** Days a worker was marked present, up to `toKey` (from `fromKey` if given). */
  daysPresent(companyId: Ref, workerId: Ref, toKey: string, fromKey?: string | null) {
    return this.model.countDocuments({ companyId, present: workerId, dateKey: { ...(fromKey ? { $gte: fromKey } : {}), $lte: toKey } });
  }

  /** Every site's haazri on one day. */
  onDay(companyId: Ref, dateKey: string) {
    return this.many(this.model.find({ companyId, dateKey }).lean());
  }

  /** Haazri days on these sites (from/to inclusive), latest first. */
  search(companyId: Ref, q: { siteIds?: Ref[]; fromKey?: string | null; toKey?: string | null } = {}) {
    return this.many(
      this.model
        .find({
          companyId,
          ...(q.siteIds ? { siteId: { $in: q.siteIds } } : {}),
          ...(q.fromKey || q.toKey ? { dateKey: { ...(q.fromKey ? { $gte: q.fromKey } : {}), ...(q.toKey ? { $lte: q.toKey } : {}) } } : {}),
        })
        .sort({ dateKey: -1 })
        .lean(),
    );
  }
}
