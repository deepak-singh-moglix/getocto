import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { UpiPayment } from '../schemas';
import { BaseRepository } from './base.repository';

@Injectable()
export class UpiPaymentRepository extends BaseRepository<UpiPayment> {
  constructor(@InjectModel('UpiPayment') model: Model<UpiPayment>) {
    super(model);
  }
}
