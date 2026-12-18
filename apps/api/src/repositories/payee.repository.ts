import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Payee } from '../schemas';
import { BaseRepository } from './base.repository';

@Injectable()
export class PayeeRepository extends BaseRepository<Payee> {
  constructor(@InjectModel('Payee') model: Model<Payee>) {
    super(model);
  }
}
