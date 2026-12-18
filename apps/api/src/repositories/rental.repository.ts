import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Rental } from '../schemas';
import { BaseRepository } from './base.repository';

@Injectable()
export class RentalRepository extends BaseRepository<Rental> {
  constructor(@InjectModel('Rental') model: Model<Rental>) {
    super(model);
  }
}
