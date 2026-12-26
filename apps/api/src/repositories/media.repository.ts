import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ANY_COMPANY } from '../core/tenancy';
import { Media } from '../schemas';
import { BaseRepository } from './base.repository';

type Ref = string;

/** Stored files (photos, voice notes, PDFs). A file may arrive before we know its company. */
@Injectable()
export class MediaRepository extends BaseRepository<Media> {
  constructor(@InjectModel('Media') model: Model<Media>) {
    super(model);
  }

  /** A file by id (callers check who may see it). */
  byId(id: Ref) {
    return this.one(this.model.findById(id).setOptions(ANY_COMPANY).lean());
  }

  update(id: Ref, $set: Partial<Media>) {
    return this.model.updateOne({ _id: id }, { $set }).setOptions(ANY_COMPANY);
  }

  /** Earlier files of the company of these kinds since a time that could be the same image (same hash, or hashed). */
  lookalikeCandidates(m: Pick<Media, 'id' | 'companyId' | 'sha256'>, kinds: string[], since: Date, limit = 2000) {
    return this.many(
      this.model
        .find({
          companyId: m.companyId,
          _id: { $ne: m.id },
          kind: { $in: kinds },
          createdAt: { $gte: since },
          $or: [{ sha256: m.sha256 }, { dhash: { $ne: null } }],
        })
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean(),
    );
  }
}
