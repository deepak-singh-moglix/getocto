import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Worker } from '../schemas';
import { BaseRepository } from './base.repository';

type Ref = string;

/** Daily-wage workers (mistri, beldar) of a company, usually tied to one site. */
@Injectable()
export class WorkerRepository extends BaseRepository<Worker> {
  constructor(@InjectModel('Worker') model: Model<Worker>) {
    super(model);
  }

  inCompany(companyId: Ref, id: Ref) {
    return this.one(this.model.findOne({ _id: id, companyId }).lean());
  }

  update(companyId: Ref, id: Ref, $set: Partial<Worker>) {
    return this.model.updateOne({ _id: id, companyId }, { $set });
  }

  activeOf(companyId: Ref) {
    return this.many(this.model.find({ companyId, active: true }).lean());
  }

  /** Names of everyone not switched off (for the AI's name list). */
  names(companyId: Ref) {
    return this.many<Pick<Worker, 'id' | 'name'>>(this.model.find({ companyId, active: { $ne: false } }, { name: 1 }).lean());
  }

  /** Active workers of one site, by name. */
  onSite(companyId: Ref, siteId: Ref) {
    return this.many(this.model.find({ companyId, siteId, active: true }).sort({ name: 1 }).lean());
  }

  /** Active workers of a site plus those tied to no site. */
  availableTo(companyId: Ref, siteId: Ref) {
    return this.many(this.model.find({ companyId, active: true, $or: [{ siteId }, { siteId: null }] }).lean());
  }

  /** Everyone else in the company (to tell same-name workers apart). */
  othersThan(companyId: Ref, id: Ref) {
    return this.many(this.model.find({ companyId, _id: { $ne: id } }).lean());
  }
}
