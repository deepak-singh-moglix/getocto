import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { WageSheet } from '../schemas';
import { BaseRepository } from './base.repository';

type Ref = string;

/** A week's figures as the owner approved them. */
export interface SheetApproval {
  weekFrom: string;
  lines: WageSheet['lines'];
  total: number;
  approvedBy: Ref;
}

/** Weekly wage sheets (hafta), one per site per week; saved once approved, then PAID. */
@Injectable()
export class WageSheetRepository extends BaseRepository<WageSheet> {
  constructor(@InjectModel('WageSheet') model: Model<WageSheet>) {
    super(model);
  }

  /** The saved sheet of a site's week (keyed by the week's last day). */
  forWeek(companyId: Ref, siteId: Ref, weekTo: string) {
    return this.one(this.model.findOne({ companyId, siteId, weekTo }).lean());
  }

  /** The site's last paid week before this one. */
  lastPaidBefore(companyId: Ref, siteId: Ref, weekFrom: string) {
    return this.one(
      this.model
        .findOne({ companyId, siteId, status: 'PAID', weekTo: { $lt: weekFrom } })
        .sort({ weekTo: -1 })
        .lean(),
    );
  }

  /** Saves the owner's approval, unless the week is already paid. */
  approve(companyId: Ref, siteId: Ref, weekTo: string, a: SheetApproval) {
    return this.model.updateOne(
      { companyId, siteId, weekTo, status: { $ne: 'PAID' } },
      { $set: { ...a, status: 'APPROVED', approvedAt: new Date() } },
      { upsert: true },
    );
  }

  /** Saves the week as approved only if nothing is saved yet. */
  approveIfUnsaved(companyId: Ref, siteId: Ref, weekTo: string, a: SheetApproval) {
    return this.model.updateOne({ companyId, siteId, weekTo }, { $setOnInsert: { ...a, status: 'APPROVED', approvedAt: new Date() } }, { upsert: true });
  }

  /** Claims an approved sheet for paying (so two taps pay once); null if someone else did. */
  claimForPayment(companyId: Ref, id: Ref, paidBy: Ref) {
    return this.one(
      this.model.findOneAndUpdate({ _id: id, companyId, status: 'APPROVED' }, { $set: { status: 'PAID', paidBy, paidAt: new Date() } }, { new: true }).lean(),
    );
  }

  /** Gives up a claim when paying failed. */
  releaseClaim(companyId: Ref, id: Ref) {
    return this.model.updateOne({ _id: id, companyId }, { $set: { status: 'APPROVED', paidBy: null, paidAt: null } });
  }

  setGroup(companyId: Ref, id: Ref, groupId: string) {
    return this.model.updateOne({ _id: id, companyId }, { $set: { groupId } });
  }

  /** A paid sheet whose ledger payment was undone goes back to approved; returns it after. */
  reopen(companyId: Ref, id: Ref) {
    return this.one(
      this.model
        .findOneAndUpdate({ _id: id, companyId, status: 'PAID' }, { $set: { status: 'APPROVED', groupId: null, paidBy: null, paidAt: null } }, { new: true })
        .lean(),
    );
  }
}
