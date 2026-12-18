import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { LlmPrompt } from '../schemas';
import { BaseRepository } from './base.repository';

@Injectable()
export class LlmPromptRepository extends BaseRepository<LlmPrompt> {
  constructor(@InjectModel('LlmPrompt') model: Model<LlmPrompt>) {
    super(model);
  }
}
