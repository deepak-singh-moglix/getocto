import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Trade } from '../schemas';
import { BaseRepository } from './base.repository';

@Injectable()
export class TradeRepository extends BaseRepository<Trade> {
  constructor(@InjectModel('Trade') model: Model<Trade>) {
    super(model);
  }
}
