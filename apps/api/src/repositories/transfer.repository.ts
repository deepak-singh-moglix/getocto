import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Transfer } from '../schemas';
import { BaseRepository } from './base.repository';

@Injectable()
export class TransferRepository extends BaseRepository<Transfer> {
  constructor(@InjectModel('Transfer') model: Model<Transfer>) {
    super(model);
  }
}
