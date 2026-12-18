import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Indent } from '../schemas';
import { BaseRepository } from './base.repository';

@Injectable()
export class IndentRepository extends BaseRepository<Indent> {
  constructor(@InjectModel('Indent') model: Model<Indent>) {
    super(model);
  }
}
