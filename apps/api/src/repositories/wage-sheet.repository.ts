import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { WageSheet } from '../schemas';
import { BaseRepository } from './base.repository';

@Injectable()
export class WageSheetRepository extends BaseRepository<WageSheet> {
  constructor(@InjectModel('WageSheet') model: Model<WageSheet>) {
    super(model);
  }
}
