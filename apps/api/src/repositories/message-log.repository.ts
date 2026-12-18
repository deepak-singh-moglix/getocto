import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { MessageLog } from '../schemas';
import { BaseRepository } from './base.repository';

@Injectable()
export class MessageLogRepository extends BaseRepository<MessageLog> {
  constructor(@InjectModel('MessageLog') model: Model<MessageLog>) {
    super(model);
  }
}
