import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { DailyProgress } from '../schemas';
import { BaseRepository } from './base.repository';

@Injectable()
export class DailyProgressRepository extends BaseRepository<DailyProgress> {
  constructor(@InjectModel('DailyProgress') model: Model<DailyProgress>) {
    super(model);
  }
}
