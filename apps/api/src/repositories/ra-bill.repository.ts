import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { RaBill } from '../schemas';
import { BaseRepository } from './base.repository';

@Injectable()
export class RaBillRepository extends BaseRepository<RaBill> {
  constructor(@InjectModel('RaBill') model: Model<RaBill>) {
    super(model);
  }
}
