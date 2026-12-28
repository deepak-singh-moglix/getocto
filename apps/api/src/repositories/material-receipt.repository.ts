import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ANY_COMPANY } from '../core/tenancy';
import { MaterialReceipt } from '../schemas';
import { BaseRepository } from './base.repository';
import { groupRows, oid } from './record';

type Ref = string;
type Filter = Record<string, any>;

/** Which deliveries to read. Unset fields don't filter. Dates are when the delivery was logged. */
export interface ReceiptQuery {
  siteIds?: Ref[];
  from?: Date | null;
  to?: Date | null;
  status?: MaterialReceipt['status'];
  /** From this dealer: linked by id, or (with `name`) a typed dealer name that matches. */
  dealer?: { id?: Ref; name?: RegExp };
}

/** Material deliveries (challans), confirmed or disputed by the dealer. */
@Injectable()
export class MaterialReceiptRepository extends BaseRepository<MaterialReceipt> {
  constructor(@InjectModel('MaterialReceipt') model: Model<MaterialReceipt>) {
    super(model);
  }

  inCompany(companyId: Ref, id: Ref) {
    return this.one(this.model.findOne({ _id: id, companyId }).lean());
  }

  /** A delivery from a dealer's signed link: the link names the delivery, the delivery names the company. */
  byIdAnyCompany(id: Ref) {
    return this.one(this.model.findById(id).setOptions(ANY_COMPANY).lean());
  }

  update(companyId: Ref, id: Ref, $set: Partial<MaterialReceipt>) {
    return this.model.updateOne({ _id: id, companyId }, { $set });
  }

  /** Puts an amount on a delivery; returns the updated delivery. */
  setAmount(companyId: Ref, id: Ref, amount: number) {
    return this.one(this.model.findOneAndUpdate({ _id: id, companyId }, { $set: { amount } }, { new: true }).lean());
  }

  /** Fills in a delivery's amount (and dealer) only if it still has none. */
  fillAmount(companyId: Ref, id: Ref, $set: Partial<MaterialReceipt>) {
    return this.model.updateOne({ _id: id, companyId, amount: null }, { $set });
  }

  /** Deliveries matching the query, newest first unless `oldest`. */
  search(companyId: Ref, q: ReceiptQuery = {}, o: { oldest?: boolean } = {}) {
    const f: Filter = { companyId };
    if (q.siteIds) f.siteId = { $in: q.siteIds };
    if (q.from || q.to) f.createdAt = { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lt: q.to } : {}) };
    if (q.status) f.status = q.status;
    if (q.dealer?.id) f.$or = [{ dealerId: q.dealer.id }, ...(q.dealer.name ? [{ dealerName: q.dealer.name }] : [])];
    else if (q.dealer?.name) f.dealerName = q.dealer.name;
    return this.many(
      this.model
        .find(f)
        .sort({ createdAt: o.oldest ? 1 : -1 })
        .lean(),
    );
  }

  /** A dealer's deliveries: linked to them, or unlinked with a matching typed name. */
  ofDealer(companyId: Ref, dealerId: Ref, name: RegExp) {
    return this.many(this.model.find({ companyId, $or: [{ dealerId }, { dealerId: null, dealerName: name }] }).lean());
  }

  /** The dealer's latest delivery still without an amount (editable). */
  latestUnpricedOfDealer(companyId: Ref, dealerId: Ref) {
    return this.one(
      this.model
        .findOne({ companyId, dealerId, amount: null, status: { $in: ['VERIFIED', 'PENDING_DEALER'] } })
        .sort({ createdAt: -1 })
        .lean(),
    );
  }

  /** This person's latest delivery since a time, still without an amount (a UPI payment can price it). */
  latestUnpricedBy(companyId: Ref, loggedBy: Ref, since: Date) {
    return this.one(
      this.model
        .findOne({ companyId, loggedBy, createdAt: { $gte: since }, amount: null })
        .sort({ createdAt: -1 })
        .lean(),
    );
  }

  /** Deliveries with a challan photo on these sites (latest first), optionally only one person's. */
  withPhotos(companyId: Ref, siteIds: Ref[], loggedBy?: Ref, limit = 20) {
    return this.many(
      this.model
        .find({ companyId, siteId: { $in: siteIds }, 'mediaIds.0': { $exists: true }, ...(loggedBy ? { loggedBy } : {}) })
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean(),
    );
  }

  /** How many deliveries each site has in each status. */
  async statusCountsBySite(companyId: Ref): Promise<{ siteId: string; status: MaterialReceipt['status']; n: number }[]> {
    const rows = await this.model.aggregate<{ _id: unknown }>([
      { $match: { companyId: oid(companyId) } },
      { $group: { _id: { siteId: '$siteId', status: '$status' }, n: { $sum: 1 } } },
    ]);
    return groupRows(rows);
  }

  /** Takes back deliveries a register page created, unless their dealer already confirmed them. */
  removeUnconfirmed(companyId: Ref, ids: Ref[]) {
    return this.model.deleteMany({ companyId, _id: { $in: ids }, status: { $ne: 'VERIFIED' } });
  }

  /** Whether the company has logged any delivery. */
  async hasAny(companyId: Ref): Promise<boolean> {
    return !!(await this.model.exists({ companyId }));
  }

  /** A company's first delivery entry (setup progress). */
  first(companyId: Ref) {
    return this.one(this.model.findOne({ companyId }, { createdAt: 1, dealerName: 1, items: 1 }).sort({ createdAt: 1 }).lean());
  }

  /** Latest deliveries of a company (simulator). */
  recent(companyId: Ref, limit: number) {
    return this.many(this.model.find({ companyId }).sort({ createdAt: -1 }).limit(limit).lean());
  }

  /* Platform admin (every company). */

  /** Companies that have logged at least one delivery. */
  async companyIdsAnyCompany(): Promise<string[]> {
    const ids = await this.model.distinct('companyId').setOptions(ANY_COMPANY);
    return ids.map(String);
  }
}
