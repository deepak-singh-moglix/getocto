import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ANY_COMPANY } from '../core/tenancy';
import { Dealer } from '../schemas';
import { BaseRepository } from './base.repository';

type Ref = string;

/** Material dealers of a company. The same phone can be a dealer for several companies. */
@Injectable()
export class DealerRepository extends BaseRepository<Dealer> {
  constructor(@InjectModel('Dealer') model: Model<Dealer>) {
    super(model);
  }

  inCompany(companyId: Ref, id: Ref) {
    return this.one(this.model.findOne({ _id: id, companyId }).lean());
  }

  ofCompany(companyId: Ref) {
    return this.many(this.model.find({ companyId }).lean());
  }

  /** Dealers of the company with these phones. */
  byPhones(companyId: Ref | Ref[], phones: string[]) {
    return this.many(this.model.find({ companyId: Array.isArray(companyId) ? { $in: companyId } : companyId, phone: { $in: phones } }).lean());
  }

  /** Every company's dealer entry for this phone (a dealer's own chat). */
  byPhoneAnyCompany(phone: string) {
    return this.many(this.model.find({ phone }).setOptions(ANY_COMPANY).lean());
  }

  /** A dealer from a signed link: the link names the dealer, the dealer names the company. */
  byIdAnyCompany(id: Ref) {
    return this.one(this.model.findById(id).setOptions(ANY_COMPANY).lean());
  }

  /** This dealer of the company, only if it has this phone. */
  withPhone(companyId: Ref, id: Ref, phone: string) {
    return this.one(this.model.findOne({ _id: id, companyId, phone }).lean());
  }

  setPhone(companyId: Ref, id: Ref, phone: string) {
    return this.model.updateOne({ _id: id, companyId }, { $set: { phone } });
  }

  /* Platform admin (every company). */

  /** Every dealer with a phone (the simulator can be them). */
  allWithPhone() {
    return this.many(
      this.model
        .find({ phone: { $ne: null } })
        .setOptions(ANY_COMPANY)
        .lean(),
    );
  }

  allCompanyIds() {
    return this.many<Pick<Dealer, 'id' | 'companyId'>>(this.model.find({}, { companyId: 1 }).setOptions(ANY_COMPANY).lean());
  }

  countAll() {
    return this.model.countDocuments().setOptions(ANY_COMPANY);
  }

  /** Deleting a dealer's number: every company keeps the dealer by name, without the phone. */
  async forgetPhoneAnyCompany(phone: string): Promise<number> {
    return (await this.model.updateMany({ phone }, { $set: { phone: null } }).setOptions(ANY_COMPANY)).modifiedCount;
  }
}
