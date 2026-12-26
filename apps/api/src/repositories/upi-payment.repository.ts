import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ANY_COMPANY } from '../core/tenancy';
import { UpiPayment } from '../schemas';
import { BaseRepository } from './base.repository';

type Ref = string;
/** A Mongo filter (built here, so callers never write one). */
type Filter = Record<string, any>;

/** UPI screenshots read into payments. PENDING_TAG ones wait for the owner to say which site. */
@Injectable()
export class UpiPaymentRepository extends BaseRepository<UpiPayment> {
  constructor(@InjectModel('UpiPayment') model: Model<UpiPayment>) {
    super(model);
  }

  inCompany(companyId: Ref, id: Ref) {
    return this.one(this.model.findOne({ _id: id, companyId }).lean());
  }

  /** A payment already sent with this UTR (not itself a duplicate). */
  byUtr(companyId: Ref, utr: string) {
    return this.one(this.model.findOne({ companyId, utr, status: { $ne: 'DUPLICATE' } }).lean());
  }

  update(companyId: Ref, id: Ref, $set: Partial<UpiPayment>) {
    return this.model.updateOne({ _id: id, companyId }, { $set });
  }

  /** Payments waiting for a site, oldest first. */
  pending(companyId: Ref) {
    return this.many(this.model.find({ companyId, status: 'PENDING_TAG' }).sort({ paidAt: 1 }).lean());
  }

  pendingCount(companyId: Ref) {
    return this.model.countDocuments({ companyId, status: 'PENDING_TAG' });
  }

  /** The same payee as this payment: same UPI id, or the same name when there is no UPI id. */
  private samePayee(p: Pick<UpiPayment, 'upiId' | 'payeeName'>): Filter[] {
    const or: Filter[] = [];
    if (p.upiId) or.push({ upiId: p.upiId });
    if (p.payeeName) or.push({ upiId: null, payeeName: p.payeeName });
    return or.length ? or : [{ _id: null }];
  }

  /** Other payments to the same payee still waiting for a site. */
  pendingToSamePayee(p: Pick<UpiPayment, 'companyId' | 'upiId' | 'payeeName'>) {
    return this.many(this.model.find({ companyId: p.companyId, status: 'PENDING_TAG', $or: this.samePayee(p) }).lean());
  }

  /** Sets every waiting payment to the same payee at once (e.g. "always personal"). */
  updatePendingToSamePayee(p: Pick<UpiPayment, 'companyId' | 'upiId' | 'payeeName'>, $set: Partial<UpiPayment>) {
    return this.model.updateMany({ companyId: p.companyId, status: 'PENDING_TAG', $or: this.samePayee(p) }, { $set });
  }

  /** Ids of payments to someone: payee name matches, or one of these labelled payees. */
  async idsPaidTo(companyId: Ref, who: { name?: RegExp; payeeIds?: Ref[] }): Promise<string[]> {
    const or: Filter[] = [];
    if (who.name) or.push({ payeeName: who.name });
    if (who.payeeIds?.length) or.push({ payeeId: { $in: who.payeeIds } });
    if (!or.length) return [];
    return (await this.model.distinct('_id', { companyId, $or: or })).map(String);
  }

  /** Waiting payments to someone, paid in [from, to). */
  pendingPaidTo(companyId: Ref, name: RegExp, payeeIds: Ref[], from?: Date | null, to?: Date | null) {
    return this.many(
      this.model
        .find({
          companyId,
          status: 'PENDING_TAG',
          ...(from || to ? { paidAt: { ...(from ? { $gte: from } : {}), ...(to ? { $lt: to } : {}) } } : {}),
          $or: [{ payeeName: name }, ...(payeeIds.length ? [{ payeeId: { $in: payeeIds } }] : [])],
        })
        .lean(),
    );
  }

  /** Who these payments went to. */
  payeesOf(companyId: Ref, ids: Ref[]) {
    return ids.length
      ? this.many<Pick<UpiPayment, 'id' | 'payeeName' | 'payeeId'>>(this.model.find({ companyId, _id: { $in: ids } }, { payeeName: 1, payeeId: 1 }).lean())
      : Promise.resolve([]);
  }

  /** Latest payments of a company (simulator). */
  recent(companyId: Ref, limit: number) {
    return this.many(this.model.find({ companyId }).setOptions(ANY_COMPANY).sort({ createdAt: -1 }).limit(limit).lean());
  }
}
