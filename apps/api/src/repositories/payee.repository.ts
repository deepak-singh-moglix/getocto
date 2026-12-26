import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ANY_COMPANY } from '../core/tenancy';
import { Payee } from '../schemas';
import { BaseRepository } from './base.repository';

type Ref = string;

/** People and shops paid by UPI, with the owner's label and default site/category. */
@Injectable()
export class PayeeRepository extends BaseRepository<Payee> {
  constructor(@InjectModel('Payee') model: Model<Payee>) {
    super(model);
  }

  /** Ids of payees whose label or name matches. */
  async idsNamed(companyId: Ref, re: RegExp): Promise<string[]> {
    return (await this.model.distinct('_id', { companyId, $or: [{ label: re }, { name: re }] })).map(String);
  }

  /** Labels and names of these payees. */
  labels(companyId: Ref, ids: Ref[]) {
    return ids.length
      ? this.many<Pick<Payee, 'id' | 'label' | 'name'>>(this.model.find({ companyId, _id: { $in: ids } }, { label: 1, name: 1 }).lean())
      : Promise.resolve([]);
  }

  byUpiId(companyId: Ref, upiId: string) {
    return this.one(this.model.findOne({ companyId, upiId: upiId.toLowerCase() }).lean());
  }

  /** A payee by normalised name; with a UPI id, one saved without an id or with the same id. */
  byNameKey(companyId: Ref, nameKey: string, upiId?: string | null) {
    return this.one(this.model.findOne({ companyId, nameKey, upiId: upiId ? { $in: [null, upiId.toLowerCase()] } : { $exists: true } }).lean());
  }

  setLabel(companyId: Ref, id: Ref, label: string) {
    return this.model.updateOne({ _id: id, companyId }, { $set: { label } });
  }

  /** Saves what we learned about a payee: by UPI id when there is one, else by name. */
  async upsert(companyId: Ref, key: { upiId?: string | null; nameKey: string }, name: string, $set: Partial<Payee>) {
    const filter = key.upiId ? { companyId, upiId: key.upiId } : { companyId, nameKey: key.nameKey, upiId: null };
    return (await this.one(
      this.model.findOneAndUpdate(filter, { $set, $setOnInsert: { name, nameKey: key.nameKey } }, { upsert: true, returnDocument: 'after' }).lean(),
    ))!;
  }

  /** Every payee of a company (simulator). */
  ofCompany(companyId: Ref) {
    return this.many(this.model.find({ companyId }).setOptions(ANY_COMPANY).lean());
  }
}
