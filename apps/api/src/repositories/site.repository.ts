import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { escapeRe } from '../common/util';
import { ANY_COMPANY } from '../core/tenancy';
import { Site } from '../schemas';
import { BaseRepository } from './base.repository';

type Ref = string;

/** Construction sites of a company. Every lookup names the company. */
@Injectable()
export class SiteRepository extends BaseRepository<Site> {
  constructor(@InjectModel('Site') model: Model<Site>) {
    super(model);
  }

  /** One site of this company, or null. */
  inCompany(companyId: Ref, id: Ref) {
    return this.one(this.model.findOne({ _id: id, companyId }).lean());
  }

  /** Every site of the company, oldest first (closed ones too). */
  ofCompany(companyId: Ref) {
    return this.many(this.model.find({ companyId }).sort({ createdAt: 1 }).lean());
  }

  /** Open sites of the company, oldest first. */
  activeOf(companyId: Ref) {
    return this.many(this.model.find({ companyId, active: true }).sort({ createdAt: 1 }).lean());
  }

  /** These sites of the company (any order); `activeOnly` drops closed ones. */
  byIds(companyId: Ref | Ref[], ids: Ref[], activeOnly = false) {
    return this.many(
      this.model
        .find({ companyId: Array.isArray(companyId) ? { $in: companyId } : companyId, _id: { $in: ids }, ...(activeOnly ? { active: true } : {}) })
        .sort({ createdAt: 1 })
        .lean(),
    );
  }

  /** A site by its exact name, ignoring case. */
  byName(companyId: Ref, name: string) {
    return this.one(this.model.findOne({ companyId, name: new RegExp(`^${escapeRe(name)}$`, 'i') }).lean());
  }

  setBudget(companyId: Ref, id: Ref, budget: Site['budget']) {
    return this.model.updateOne({ _id: id, companyId }, { $set: { budget } });
  }

  /** Forgets budget alerts that no longer apply. */
  forgetAlerts(companyId: Ref, id: Ref, keys: string[]) {
    return this.model.updateOne({ _id: id, companyId }, { $pull: { 'budget.alerted': { $in: keys } } });
  }

  /**
   * Claims a budget alert atomically (so two expenses at once send it once): true if this call
   * added `key`, false if it was already there.
   */
  async claimAlert(companyId: Ref, id: Ref, key: string, keys: string[]): Promise<boolean> {
    const r = await this.model.updateOne({ _id: id, companyId, 'budget.alerted': { $ne: key } }, { $addToSet: { 'budget.alerted': { $each: keys } } });
    return r.modifiedCount > 0;
  }

  /* Platform admin (every company). */

  all() {
    return this.many(this.model.find().setOptions(ANY_COMPANY).lean());
  }

  countActiveAll() {
    return this.model.countDocuments({ active: true }).setOptions(ANY_COMPANY);
  }

  /** A site's name, whatever company it belongs to (AI usage screen). */
  nameAnyCompany(id: Ref) {
    return this.one(this.model.findById(id, { name: 1 }).setOptions(ANY_COMPANY).lean());
  }
}
