import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Company } from '../schemas';
import { BaseRepository } from './base.repository';

type Ref = Types.ObjectId | string;

/** Customers (one per contractor firm). A company is its own scope: no companyId filter. */
@Injectable()
export class CompanyRepository extends BaseRepository<Company> {
  constructor(@InjectModel('Company') model: Model<Company>) {
    super(model);
  }

  byId(id: Ref) {
    return this.model.findById(id).lean();
  }

  /** Every company, newest first (platform admin, scheduler). */
  all() {
    return this.model.find().sort({ createdAt: -1 }).lean();
  }

  /** Names of these companies. */
  names(ids: Ref[]) {
    return this.model.find({ _id: { $in: ids } }, { name: 1 }).lean();
  }

  setWageDay(id: Ref, day: number) {
    return this.model.updateOne({ _id: id }, { $set: { 'settings.wageDay': day } });
  }

  /** The owner runs the site themself: they get the haazri and progress prompts. */
  setOwnerOnSite(id: Ref) {
    return this.model.updateOne({ _id: id }, { $set: { ownerOnSite: true } });
  }
}
