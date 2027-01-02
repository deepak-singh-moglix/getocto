import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { MessageTrace } from '../schemas';
import { BaseRepository } from './base.repository';

/** Step-by-step traces of inbound messages. Platform data for the OCTO admin: no company guard. */
@Injectable()
export class MessageTraceRepository extends BaseRepository<MessageTrace> {
  constructor(@InjectModel('MessageTrace') model: Model<MessageTrace>) {
    super(model);
  }

  /** The trace of one inbound message log. */
  ofMessage(messageLogId: string) {
    return this.one(this.model.findOne({ messageLogId }).sort({ createdAt: -1 }).lean());
  }

  /** The traces of these log request ids. */
  byRequestIds(ids: string[]) {
    return this.many(this.model.find({ requestId: { $in: ids } }).lean());
  }

  /** Newest first; one conversation when `conv` is given. */
  latest(conv: string | null, limit: number) {
    return this.many(
      this.model
        .find(conv ? { conv } : {})
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean(),
    );
  }
}
