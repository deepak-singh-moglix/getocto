import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ANY_COMPANY } from '../core/tenancy';
import { Trade } from '../schemas';
import { BaseRepository } from './base.repository';

type Ref = string;

/** Subcontractors and trades (plumber, electrician, thekedar) of a company. */
@Injectable()
export class TradeRepository extends BaseRepository<Trade> {
  constructor(@InjectModel('Trade') model: Model<Trade>) {
    super(model);
  }

  inCompany(companyId: Ref, id: Ref) {
    return this.one(this.model.findOne({ _id: id, companyId }).lean());
  }

  ofCompany(companyId: Ref) {
    return this.many(this.model.find({ companyId }).lean());
  }

  activeOf(companyId: Ref) {
    return this.many(this.model.find({ companyId, active: true }).lean());
  }

  /** The active trade behind a phone, in whatever company (routing). */
  activeByPhone(phone: string) {
    return this.one(this.model.findOne({ phone, active: true }).setOptions(ANY_COMPANY).lean());
  }

  /** The trade behind a phone, in any company, active or not. */
  byPhoneAnyCompany(phone: string) {
    return this.one(this.model.findOne({ phone }).setOptions(ANY_COMPANY).lean());
  }

  /** Switches a trade (back) on: its trade and sites; returns it after. */
  activate(companyId: Ref, id: Ref, trade: string, siteIds: Ref[]) {
    return this.one(this.model.findOneAndUpdate({ _id: id, companyId }, { $set: { trade, siteIds, active: true } }, { new: true }).lean());
  }

  /* Platform admin (every company). */

  allActive() {
    return this.many(this.model.find({ active: true }).setOptions(ANY_COMPANY).lean());
  }

  /** Phone and company of every trade (who belongs to which customer). */
  allPhones() {
    return this.many<Pick<Trade, 'id' | 'phone' | 'companyId'>>(this.model.find({}, { phone: 1, companyId: 1 }).setOptions(ANY_COMPANY).lean());
  }

  allCompanyIds() {
    return this.many<Pick<Trade, 'id' | 'companyId'>>(this.model.find({}, { companyId: 1 }).setOptions(ANY_COMPANY).lean());
  }

  countAll() {
    return this.model.countDocuments().setOptions(ANY_COMPANY);
  }
}
