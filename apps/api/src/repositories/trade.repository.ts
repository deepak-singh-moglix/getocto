import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ANY_COMPANY } from '../core/tenancy';
import { Trade } from '../schemas';
import { BaseRepository } from './base.repository';

type Ref = Types.ObjectId | string;

/** Subcontractors and trades (plumber, electrician, thekedar) of a company. */
@Injectable()
export class TradeRepository extends BaseRepository<Trade> {
  constructor(@InjectModel('Trade') model: Model<Trade>) {
    super(model);
  }

  inCompany(companyId: Ref, id: Ref) {
    return this.model.findOne({ _id: id, companyId }).lean();
  }

  ofCompany(companyId: Ref) {
    return this.model.find({ companyId }).lean();
  }

  activeOf(companyId: Ref) {
    return this.model.find({ companyId, active: true }).lean();
  }

  /** The active trade behind a phone, in whatever company (routing). */
  activeByPhone(phone: string) {
    return this.model.findOne({ phone, active: true }).setOptions(ANY_COMPANY).lean();
  }

  /** The trade behind a phone as an editable document (any company, active or not). */
  docByPhone(phone: string) {
    return this.model.findOne({ phone }).setOptions(ANY_COMPANY);
  }

  /* Platform admin (every company). */

  allActive() {
    return this.model.find({ active: true }).setOptions(ANY_COMPANY).lean();
  }

  /** Phone and company of every trade (who belongs to which customer). */
  allPhones() {
    return this.model.find({}, { phone: 1, companyId: 1 }).setOptions(ANY_COMPANY).lean();
  }

  allCompanyIds() {
    return this.model.find({}, { companyId: 1 }).setOptions(ANY_COMPANY).lean();
  }

  countAll() {
    return this.model.countDocuments().setOptions(ANY_COMPANY);
  }
}
