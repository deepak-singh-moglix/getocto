import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Media } from '../schemas';
import { BaseRepository } from './base.repository';

@Injectable()
export class MediaRepository extends BaseRepository<Media> {
  constructor(@InjectModel('Media') model: Model<Media>) {
    super(model);
  }
}
