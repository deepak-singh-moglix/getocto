import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MessageTrace } from '../schemas';
import { BaseRepository } from './base.repository';

/** Step-by-step traces of inbound messages. Platform data for the OCTO admin: no company guard. */
@Injectable()
export class MessageTraceRepository extends BaseRepository<MessageTrace> {
  constructor(@InjectModel('MessageTrace') model: Model<MessageTrace>) {
    super(model);
  }

  /** The trace of one inbound message log. */
  ofMessage(messageLogId: Types.ObjectId) {
    return this.model.findOne({ messageLogId }).sort({ createdAt: -1 }).lean();
  }

  /** Newest first; one conversation when `conv` is given. */
  latest(conv: string | null, limit: number) {
    return this.model
      .find(conv ? { conv } : {})
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();
  }
}
