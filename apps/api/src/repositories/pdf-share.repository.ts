import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ANY_COMPANY } from '../core/tenancy';
import { PdfShare } from '../schemas';
import { BaseRepository } from './base.repository';
import { groupRows } from './record';

type Ref = string;

/** PDFs sent to people on WhatsApp, each with its own link and open count. */
@Injectable()
export class PdfShareRepository extends BaseRepository<PdfShare> {
  constructor(@InjectModel('PdfShare') model: Model<PdfShare>) {
    super(model);
  }

  /** Shares of these invoice payments, newest first. */
  ofPayments(companyId: Ref, paymentIds: Ref[]) {
    return this.many(
      this.model
        .find({ companyId, paymentId: { $in: paymentIds } })
        .sort({ createdAt: -1 })
        .lean(),
    );
  }

  /** The company's latest shares of any kind, newest first. */
  latest(companyId: Ref, limit: number) {
    return this.many(this.model.find({ companyId }).sort({ createdAt: -1 }).limit(limit).lean());
  }

  /** Counts one open by a person; returns the share after. */
  countOpen(companyId: Ref, id: Ref, at: Date) {
    return this.one(this.model.findOneAndUpdate({ _id: id, companyId }, { $inc: { opens: 1 }, $set: { lastOpenedAt: at } }, { new: true }).lean());
  }

  /** Notes when it was first opened (only the first time). */
  markFirstOpen(companyId: Ref, id: Ref, at: Date) {
    return this.model.updateOne({ _id: id, companyId, firstOpenedAt: null }, { $set: { firstOpenedAt: at } });
  }

  /* Public links and the platform admin (every company). */

  /** A shared link is opened by someone with no login: the token is the key. */
  byTokenAnyCompany(token: string) {
    return this.one(this.model.findOne({ token }).setOptions(ANY_COMPANY).lean());
  }

  /** Per company: PDFs shared and how many of those were opened. */
  async countsByCompanyAnyCompany(): Promise<{ companyId: string; sent: number; opened: number }[]> {
    const rows = await this.model
      .aggregate<{ _id: unknown }>([{ $group: { _id: '$companyId', sent: { $sum: 1 }, opened: { $sum: { $cond: [{ $gt: ['$opens', 0] }, 1, 0] } } } }])
      .option(ANY_COMPANY);
    return groupRows(rows, 'companyId');
  }
}
