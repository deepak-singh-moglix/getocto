import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Worker } from '../schemas';
import { BaseRepository } from './base.repository';

@Injectable()
export class WorkerRepository extends BaseRepository<Worker> {
  constructor(@InjectModel('Worker') model: Model<Worker>) {
    super(model);
  }
}
