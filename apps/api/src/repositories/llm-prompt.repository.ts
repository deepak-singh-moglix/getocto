import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { LlmPrompt } from '../schemas';
import { BaseRepository } from './base.repository';

/** System prompts the model calls used, each stored once by version (a hash of the text). */
@Injectable()
export class LlmPromptRepository extends BaseRepository<LlmPrompt> {
  constructor(@InjectModel('LlmPrompt') model: Model<LlmPrompt>) {
    super(model);
  }

  byVersion(version: string | null | undefined) {
    return this.one(this.model.findOne({ version }).lean());
  }

  /** Stores a prompt the first time it is used. */
  remember(version: string, text: string) {
    return this.model.updateOne({ version }, { $setOnInsert: { version, text, chars: text.length, firstUsedAt: new Date() } }, { upsert: true });
  }
}
