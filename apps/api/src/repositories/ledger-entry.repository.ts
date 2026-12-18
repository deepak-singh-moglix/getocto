import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { LedgerEntry } from '../schemas';
import { BaseRepository } from './base.repository';

@Injectable()
export class LedgerEntryRepository extends BaseRepository<LedgerEntry> {
  constructor(@InjectModel('LedgerEntry') model: Model<LedgerEntry>) {
    super(model);
  }
}
