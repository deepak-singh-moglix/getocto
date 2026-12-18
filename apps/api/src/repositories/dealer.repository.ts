import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Dealer } from '../schemas';
import { BaseRepository } from './base.repository';

@Injectable()
export class DealerRepository extends BaseRepository<Dealer> {
  constructor(@InjectModel('Dealer') model: Model<Dealer>) {
    super(model);
  }
}
