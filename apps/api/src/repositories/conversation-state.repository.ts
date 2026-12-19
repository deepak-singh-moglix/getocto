import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ConversationState } from '../schemas';
import { BaseRepository } from './base.repository';

type Ref = Types.ObjectId | string;

/** Per-phone chat state: channel, 24h window, active site, the question OCTO is waiting on. Keyed by phone, not company. */
@Injectable()
export class ConversationStateRepository extends BaseRepository<ConversationState> {
  constructor(@InjectModel('ConversationState') model: Model<ConversationState>) {
    super(model);
  }

  byPhone(phone: string) {
    return this.model.findOne({ phone }).lean();
  }

  /** Creates the state if the phone has none. */
  patch(phone: string, patch: Partial<ConversationState>) {
    return this.model.updateOne({ phone }, { $set: patch }, { upsert: true });
  }

  all() {
    return this.model.find().lean();
  }
}
