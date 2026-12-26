import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ANY_COMPANY } from '../core/tenancy';
import { Group } from '../schemas';
import { BaseRepository } from './base.repository';

type Ref = string;

/**
 * Chat groups (WhatsApp or web) of a company. Messages arrive keyed by group, not company, so
 * lookups by id, external id or member are cross-company on purpose.
 */
@Injectable()
export class GroupRepository extends BaseRepository<Group> {
  constructor(@InjectModel('Group') model: Model<Group>) {
    super(model);
  }

  /** Members of every active group (the in-memory membership index). */
  allActiveMembers() {
    return this.many<Pick<Group, 'id' | 'members'>>(this.model.find({ active: true }, { members: 1 }).setOptions(ANY_COMPANY).lean());
  }

  activeById(id: Ref) {
    return this.one(this.model.findOne({ _id: id, active: true }).setOptions(ANY_COMPANY).lean());
  }

  /** The group a channel knows by its own id (WhatsApp group id). */
  activeByExternal(channel: string, externalId: string) {
    return this.one(this.model.findOne({ channel, externalId, active: true }).setOptions(ANY_COMPANY).lean());
  }

  /** The group a WhatsApp create-group request made (the webhook names the request). */
  byRequest(channel: string, requestId: string) {
    return this.one(this.model.findOne({ channel, requestId }).setOptions(ANY_COMPANY).lean());
  }

  /** Active groups this phone is in, oldest first. */
  activeForPhone(phone: string) {
    return this.many(this.model.find({ members: phone, active: true }).setOptions(ANY_COMPANY).sort({ createdAt: 1 }).lean());
  }

  /** Active groups of a company, oldest first. */
  activeOf(companyId: Ref) {
    return this.many(this.model.find({ companyId, active: true }).sort({ createdAt: 1 }).lean());
  }

  addMembers(id: Ref, phones: string[]) {
    return this.one(
      this.model
        .findOneAndUpdate({ _id: id }, { $addToSet: { members: { $each: phones } } }, { new: true })
        .setOptions(ANY_COMPANY)
        .lean(),
    );
  }

  removeMember(id: Ref, phone: string) {
    return this.one(
      this.model
        .findOneAndUpdate({ _id: id }, { $pull: { members: phone } }, { new: true })
        .setOptions(ANY_COMPANY)
        .lean(),
    );
  }

  update(id: Ref, $set: Partial<Group>) {
    return this.one(this.model.findOneAndUpdate({ _id: id }, { $set }, { new: true }).setOptions(ANY_COMPANY).lean());
  }

  /* Platform admin (every company). */

  allActive() {
    return this.many(this.model.find({ active: true }).setOptions(ANY_COMPANY).lean());
  }

  allCompanyIds() {
    return this.many<Pick<Group, 'id' | 'companyId'>>(this.model.find({}, { companyId: 1 }).setOptions(ANY_COMPANY).lean());
  }
}
