import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { RegisterRow, StockRegister } from '../schemas';
import { BaseRepository } from './base.repository';

type Ref = Types.ObjectId | string;

/** Register pages read from photos: drafts the user checks, then saved or cancelled. */
@Injectable()
export class StockRegisterRepository extends BaseRepository<StockRegister> {
  constructor(@InjectModel('StockRegister') model: Model<StockRegister>) {
    super(model);
  }

  inCompany(companyId: Ref, id: Ref) {
    return this.model.findOne({ _id: id, companyId }).lean();
  }

  /** Changes a draft's rows; false if it is no longer a draft (already saved or cancelled). */
  async setRows(companyId: Ref, id: Ref, rows: RegisterRow[]) {
    const res = await this.model.updateOne({ _id: id, companyId, status: 'DRAFT' }, { $set: { rows } });
    return res.modifiedCount > 0;
  }

  /** Moves a page from one status to the next; false if someone else got there first (a double tap). */
  async claim(companyId: Ref, id: Ref, from: StockRegister['status'], $set: Partial<StockRegister>) {
    const res = await this.model.updateOne({ _id: id, companyId, status: from }, { $set });
    return res.modifiedCount > 0;
  }

  /** Forgets a delivery once its dealer has been picked. */
  dropReceipt(companyId: Ref, id: Ref, receiptId: Ref) {
    return this.model.updateOne({ _id: id, companyId }, { $pull: { awaitingDealer: receiptId } });
  }
}
