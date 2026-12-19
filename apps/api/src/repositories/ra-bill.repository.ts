import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { RaBill } from '../schemas';
import { BaseRepository } from './base.repository';

type Ref = Types.ObjectId | string;

/** Running-account bills a site raised to its client, numbered per site. */
@Injectable()
export class RaBillRepository extends BaseRepository<RaBill> {
  constructor(@InjectModel('RaBill') model: Model<RaBill>) {
    super(model);
  }

  /** A site's bills, latest number first. */
  ofSite(companyId: Ref, siteId: Ref) {
    return this.model.find({ companyId, siteId }).sort({ number: -1 }).lean();
  }
}
