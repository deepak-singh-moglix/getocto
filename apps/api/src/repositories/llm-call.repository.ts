import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { LlmCall } from '../schemas';
import { BaseRepository } from './base.repository';

@Injectable()
export class LlmCallRepository extends BaseRepository<LlmCall> {
  constructor(@InjectModel('LlmCall') model: Model<LlmCall>) {
    super(model);
  }
}
