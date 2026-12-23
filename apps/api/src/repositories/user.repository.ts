import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ANY_COMPANY } from '../core/tenancy';
import { Lang } from '../common/i18n';
import { User } from '../schemas';
import { BaseRepository } from './base.repository';

type Ref = Types.ObjectId | string;

/** Owners and supervisors. A phone belongs to one company. */
@Injectable()
export class UserRepository extends BaseRepository<User> {
  constructor(@InjectModel('User') model: Model<User>) {
    super(model);
  }

  /** One person of this company, or null. */
  inCompany(companyId: Ref, id: Ref) {
    return this.model.findOne({ _id: id, companyId }).lean();
  }

  /** Everyone in the company. */
  ofCompany(companyId: Ref) {
    return this.model.find({ companyId }).lean();
  }

  /** People of the company with these phones. */
  byPhones(companyId: Ref | { $in: Ref[] }, phones: string[]) {
    return this.model.find({ companyId, phone: { $in: phones } }).lean();
  }

  /** The active owner or supervisor behind a phone, in whatever company (sign-in, routing). */
  activeByPhone(phone: string) {
    return this.model.findOne({ phone, active: true }).setOptions(ANY_COMPANY).lean();
  }

  /** Whether the phone is an active owner or supervisor anywhere. */
  async phoneInUse(phone: string): Promise<boolean> {
    return !!(await this.model.exists({ phone, active: true }).setOptions(ANY_COMPANY));
  }

  /** The person behind a phone as an editable document (any company, active or not). */
  docByPhone(phone: string) {
    return this.model.findOne({ phone }).setOptions(ANY_COMPANY);
  }

  /** Whether this phone is an active owner of the company. */
  async isActiveOwner(companyId: Ref, phone: string): Promise<boolean> {
    return !!(await this.model.exists({ phone, role: 'OWNER', companyId, active: true }));
  }

  /** The reply language one person picked; null goes back to the company's default. */
  setLanguage(companyId: Ref, id: Ref, language: Lang | null) {
    return this.model.updateOne({ _id: id, companyId }, { $set: { language } });
  }

  ownerOf(companyId: Ref) {
    return this.model.findOne({ companyId, role: 'OWNER' }).lean();
  }

  /** An owner with this phone in any company (a lead who already signed up). */
  ownerByPhone(phone: string) {
    return this.model.findOne({ phone, role: 'OWNER' }).setOptions(ANY_COMPANY).lean();
  }

  activeSupervisorsOf(companyId: Ref) {
    return this.model.find({ companyId, role: 'SUPERVISOR', active: true }).lean();
  }

  /* Platform admin (every company). */

  all() {
    return this.model.find().setOptions(ANY_COMPANY).lean();
  }

  /** Phone and company of everyone (who belongs to which customer). */
  allPhones() {
    return this.model.find({}, { phone: 1, companyId: 1 }).setOptions(ANY_COMPANY).lean();
  }

  countByRole(role: User['role']) {
    return this.model.countDocuments({ role }).setOptions(ANY_COMPANY);
  }
}
