import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Alert } from '../schemas';
import { BaseRepository } from './base.repository';

@Injectable()
export class AlertRepository extends BaseRepository<Alert> {
  constructor(@InjectModel('Alert') model: Model<Alert>) {
    super(model);
  }
}
