import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { MessageLog } from '../schemas';
import { BaseRepository } from './base.repository';
import { groupRows, toRecord } from './record';

const TZ = 'Asia/Kolkata';
const DELIVERY_ORDER = ['queued', 'sent', 'delivered', 'read'];

/** Messaging activity of one conversation key (platform admin). */
export interface ConvActivity {
  /** The conversation key. */
  conv: string;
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
    return this.one(this.model.findOne({ channel, externalId, direction: 'in' }).lean());
  }

  update(id: string, $set: Record<string, unknown>) {
    return this.model.updateOne({ _id: id }, { $set });
  }

  /**
   * A delivery receipt for a message we sent. Failed always wins; otherwise the status only moves
   * forward (receipts can arrive out of order).
   */
  markDelivery(externalId: string, status: string, error: string | null): Promise<MessageLog | null> {
    const opts = { new: true } as const;
    if (status === 'failed') return this.one(this.model.findOneAndUpdate({ direction: 'out', externalId }, { $set: { status, error } }, opts).lean());
    const at = DELIVERY_ORDER.indexOf(status);
    if (at <= 0) return Promise.resolve(null);
    const before = DELIVERY_ORDER.slice(0, at);
    return this.one(this.model.findOneAndUpdate({ direction: 'out', externalId, status: { $in: before } }, { $set: { status } }, opts).lean());
  }

  /** One message by id (admin bug report). */
  byIdAnyCompany(id: string) {
    return this.one(this.model.findById(id).lean());
  }

  /** A conversation's messages around a time: `before` up to it and `after` from it, oldest first. */
  async around(conv: string, at: Date, before: number, after: number) {
    const [older, newer] = await Promise.all([
      this.many(
        this.model
          .find({ phone: conv, createdAt: { $lt: at } })
          .sort({ createdAt: -1, _id: -1 })
          .limit(before)
          .lean(),
      ),
      this.many(
        this.model
          .find({ phone: conv, createdAt: { $gte: at } })
          .sort({ createdAt: 1, _id: 1 })
          .limit(after)
          .lean(),
      ),
    ]);
    return [...older.reverse(), ...newer];
  }

  /** A conversation's latest messages, newest first. */
  history(conv: string, limit: number) {
    return this.many(this.model.find({ phone: conv }).sort({ createdAt: -1, _id: -1 }).limit(limit).lean());
  }

  /** The last few messages of a conversation since a time, except one, newest first (chat context for the AI). */
  recent(conv: string, since: Date, except: string | null | undefined, limit: number) {
    return this.many<Pick<MessageLog, 'id' | 'direction' | 'type' | 'text' | 'payload' | 'meta'>>(
      this.model
        .find({ phone: conv, _id: { $ne: except }, createdAt: { $gte: since } }, { direction: 1, type: 1, text: 1, payload: 1, meta: 1 })
        .sort({ _id: -1 })
        .limit(limit)
        .lean(),
    );
  }

  /** The latest message of each of these conversations. */
  async lastOf(convs: string[]): Promise<{ conv: string; m: MessageLog }[]> {
    const rows = await this.model
      .aggregate<{ _id: string; m: unknown }>([
        { $match: { phone: { $in: convs } } },
        { $sort: { createdAt: -1 } },
        { $group: { _id: '$phone', m: { $first: '$$ROOT' } } },
      ])
      .exec();
    return rows.map((r) => ({ conv: r._id, m: toRecord<MessageLog>(r.m) }));
  }

  /** Whether a media file was sent into one of these conversations. */
  async mediaShownIn(convs: string[], mediaId: string): Promise<boolean> {
    return !!(await this.model.exists({
      phone: { $in: convs },
      $or: [{ mediaId }, { 'payload.headerMediaId': mediaId }, { 'payload.mediaId': mediaId }],
    }));
  }

  /* Platform admin. */

  /** Per conversation: last inbound, inbound in 7 and 30 days, outbound and templates in 30 days. */
  async activity(convs: string[], since7: Date, since30: Date): Promise<ConvActivity[]> {
    const inSince = (d: Date) => ({ $sum: { $cond: [{ $and: [{ $eq: ['$direction', 'in'] }, { $gte: ['$createdAt', d] }] }, 1, 0] } });
    const rows = await this.model.aggregate<{ _id: string }>([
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
    return groupRows<ConvActivity>(rows, 'conv');
  }

  /** Outbound messages that failed since a time, newest first (every company). */
  failedSinceAnyCompany(since: Date, limit: number) {
    return this.many(
      this.model
        .find({ status: 'failed', createdAt: { $gte: since } })
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean(),
    );
  }

  /** Messages since a time (inbound only if `inboundOnly`). */
  countSince(since: Date, inboundOnly = false) {
    return this.model.countDocuments({ ...(inboundOnly ? { direction: 'in' } : {}), createdAt: { $gte: since } });
  }

  /** Inbound messages per 7-day bucket from `start` (bucket 0 = the first week). */
  async inboundPerWeek(start: Date): Promise<{ week: number; n: number }[]> {
    const week = 7 * 86_400_000;
    const rows = await this.model.aggregate<{ _id: number; n: number }>([
      { $match: { direction: 'in', createdAt: { $gte: start } } },
      { $group: { _id: { $floor: { $divide: [{ $subtract: ['$createdAt', start] }, week] } }, n: { $sum: 1 } } },
    ]);
    return groupRows(rows, 'week');
  }

  /** Inbound messages of these conversations per IST day since a time. */
  async inboundPerDay(convs: string[], since: Date): Promise<{ day: string; n: number }[]> {
    const rows = await this.model.aggregate<{ _id: string; n: number }>([
      { $match: { phone: { $in: convs }, direction: 'in', createdAt: { $gte: since } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: TZ } }, n: { $sum: 1 } } },
    ]);
    return groupRows(rows, 'day');
  }

  /** Per conversation: the last inbound message time and how many came in. */
  async lastInbound(convs: string[]): Promise<{ conv: string; last: Date; n: number }[]> {
    const rows = await this.model.aggregate<{ _id: string; last: Date; n: number }>([
      { $match: { phone: { $in: convs }, direction: 'in' } },
      { $group: { _id: '$phone', last: { $max: '$createdAt' }, n: { $sum: 1 } } },
    ]);
    return groupRows(rows, 'conv');
  }

  /** WhatsApp messages we sent since a time, counted by their latest delivery status (platform admin). */
  async deliveryCountsAnyCompany(since: Date): Promise<{ status: string; n: number }[]> {
    const rows = await this.model.aggregate<{ _id: string; n: number }>([
      { $match: { direction: 'out', channel: 'whatsapp', createdAt: { $gte: since } } },
      { $group: { _id: '$status', n: { $sum: 1 } } },
    ]);
    return groupRows(rows, 'status');
  }
}
