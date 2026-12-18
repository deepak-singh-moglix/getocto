import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { TradeJob } from '../schemas';
import { BaseRepository } from './base.repository';

@Injectable()
export class TradeJobRepository extends BaseRepository<TradeJob> {
  constructor(@InjectModel('TradeJob') model: Model<TradeJob>) {
    super(model);
  }
}
