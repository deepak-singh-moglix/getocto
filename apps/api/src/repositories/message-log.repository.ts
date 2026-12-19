import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MessageLog } from '../schemas';
import { BaseRepository } from './base.repository';

const TZ = 'Asia/Kolkata';

/** Messaging activity of one conversation key (platform admin). */
export interface ConvActivity {
  _id: string;
  lastIn: Date | null;
  in7: number;
  in30: number;
  out30: number;
  templates30: number;
}

/**
 * Every message in and out, keyed by conversation (a phone, or g:<group> for a group).
 * Conversations are not company-scoped: a phone belongs to one company, a dealer to several.
 */
@Injectable()
export class MessageLogRepository extends BaseRepository<MessageLog> {
  constructor(@InjectModel('MessageLog') model: Model<MessageLog>) {
    super(model);
  }

  /** The inbound message a channel already delivered with this id (duplicate webhooks). */
  inbound(channel: string, externalId: string) {
    return this.model.findOne({ channel, externalId, direction: 'in' }).lean();
  }

  update(id: Types.ObjectId, $set: Record<string, unknown>) {
    return this.model.updateOne({ _id: id }, { $set });
  }

  /** A conversation's latest messages, newest first. */
  history(conv: string, limit: number) {
    return this.model.find({ phone: conv }).sort({ createdAt: -1, _id: -1 }).limit(limit).lean();
  }

  /** The last few messages of a conversation since a time, except one, newest first (chat context for the AI). */
  recent(conv: string, since: Date, except: Types.ObjectId | null | undefined, limit: number) {
    return this.model
      .find({ phone: conv, _id: { $ne: except }, createdAt: { $gte: since } }, { direction: 1, type: 1, text: 1, payload: 1, meta: 1 })
      .sort({ _id: -1 })
      .limit(limit)
      .lean();
  }

  /** The latest message of each of these conversations. */
  async lastOf(convs: string[]): Promise<{ _id: string; m: MessageLog }[]> {
    return this.model
      .aggregate([{ $match: { phone: { $in: convs } } }, { $sort: { createdAt: -1 } }, { $group: { _id: '$phone', m: { $first: '$$ROOT' } } }])
      .exec();
  }

  /** Whether a media file was sent into one of these conversations. */
  async mediaShownIn(convs: string[], mediaId: string): Promise<boolean> {
    const oid = new Types.ObjectId(mediaId);
    return !!(await this.model.exists({
      phone: { $in: convs },
      $or: [{ mediaId: oid }, { 'payload.headerMediaId': mediaId }, { 'payload.mediaId': mediaId }],
    }));
  }

  /* Platform admin. */

  /** Per conversation: last inbound, inbound in 7 and 30 days, outbound and templates in 30 days. */
  activity(convs: string[], since7: Date, since30: Date) {
    const inSince = (d: Date) => ({ $sum: { $cond: [{ $and: [{ $eq: ['$direction', 'in'] }, { $gte: ['$createdAt', d] }] }, 1, 0] } });
    return this.model.aggregate<ConvActivity>([
      { $match: { phone: { $in: convs } } },
      {
        $group: {
          _id: '$phone',
          lastIn: { $max: { $cond: [{ $eq: ['$direction', 'in'] }, '$createdAt', null] } },
          in7: inSince(since7),
          in30: inSince(since30),
          out30: { $sum: { $cond: [{ $and: [{ $eq: ['$direction', 'out'] }, { $gte: ['$createdAt', since30] }] }, 1, 0] } },
          templates30: { $sum: { $cond: [{ $and: [{ $eq: ['$type', 'template'] }, { $gte: ['$createdAt', since30] }] }, 1, 0] } },
        },
      },
    ]);
  }

  /** Messages since a time (inbound only if `inboundOnly`). */
  countSince(since: Date, inboundOnly = false) {
    return this.model.countDocuments({ ...(inboundOnly ? { direction: 'in' } : {}), createdAt: { $gte: since } });
  }

  /** Inbound messages per 7-day bucket from `start` (bucket 0 = the first week). */
  inboundPerWeek(start: Date) {
    const week = 7 * 86_400_000;
    return this.model.aggregate<{ _id: number; n: number }>([
      { $match: { direction: 'in', createdAt: { $gte: start } } },
      { $group: { _id: { $floor: { $divide: [{ $subtract: ['$createdAt', start] }, week] } }, n: { $sum: 1 } } },
    ]);
  }

  /** Inbound messages of these conversations per IST day since a time. */
  inboundPerDay(convs: string[], since: Date) {
    return this.model.aggregate<{ _id: string; n: number }>([
      { $match: { phone: { $in: convs }, direction: 'in', createdAt: { $gte: since } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: TZ } }, n: { $sum: 1 } } },
    ]);
  }

  /** Per conversation: the last inbound message time and how many came in. */
  lastInbound(convs: string[]) {
    return this.model.aggregate<{ _id: string; last: Date; n: number }>([
      { $match: { phone: { $in: convs }, direction: 'in' } },
      { $group: { _id: '$phone', last: { $max: '$createdAt' }, n: { $sum: 1 } } },
    ]);
  }
}
