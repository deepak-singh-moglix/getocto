import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection, Model } from 'mongoose';
import { ANY_COMPANY } from '../core/tenancy';

type Ref = string;
/** Records per collection (model name), e.g. { LedgerEntry: 42, Site: 2 }. */
export type CollectionCounts = Record<string, number>;

/** Removed last, so a delete stopped half way finds the owner again and can simply be run again. */
const LAST = ['User', 'Company'];

/**
 * Deleting a number's data (admin "Delete a number"): the one place that removes records from
 * many collections at once, so every delete filter is in this file.
 *
 * A company's data is every collection with a `companyId` field, found from the models
 * themselves: a collection added later is included without touching this file. The AI log and
 * message traces name the company in `who.companyId`.
 */
@Injectable()
export class ErasureRepository {
  constructor(@InjectConnection() private readonly conn: Connection) {}

  private model(name: string): Model<any> {
    return this.conn.model(name) as unknown as Model<any>;
  }

  /** Company-owned collections, `User` last. */
  private companyModels(): Model<any>[] {
    const ms = (Object.values(this.conn.models) as unknown as Model<any>[]).filter((m) => m.schema.path('companyId'));
    return ms.sort((a, b) => LAST.indexOf(a.modelName) - LAST.indexOf(b.modelName));
  }

  /** Records the company owns, per collection (the company itself counted as `Company`). */
  async countCompany(companyId: Ref): Promise<CollectionCounts> {
    const out: CollectionCounts = {};
    for (const m of this.companyModels()) out[m.modelName] = await m.countDocuments({ companyId });
    out.LlmCall = await this.model('LlmCall').countDocuments({ 'who.companyId': companyId });
    out.MessageTrace = await this.model('MessageTrace').countDocuments({ 'who.companyId': companyId });
    out.Company = await this.model('Company').countDocuments({ _id: companyId });
    return out;
  }

  /**
   * Deletes everything the company owns, then the company, then its people. The people go last:
   * the delete finds the company through its owner, so if it stops halfway, running it again still
   * finds what is left (at worst the owner alone, deleted as a person).
   */
  async eraseCompany(companyId: Ref): Promise<CollectionCounts> {
    const out: CollectionCounts = {};
    out.LlmCall = (await this.model('LlmCall').deleteMany({ 'who.companyId': companyId })).deletedCount;
    out.MessageTrace = (await this.model('MessageTrace').deleteMany({ 'who.companyId': companyId })).deletedCount;
    const models = this.companyModels();
    for (const m of models.filter((x) => x.modelName !== 'User')) out[m.modelName] = (await m.deleteMany({ companyId })).deletedCount;
    out.Company = (await this.model('Company').deleteOne({ _id: companyId })).deletedCount;
    const users = models.find((x) => x.modelName === 'User');
    if (users) out.User = (await users.deleteMany({ companyId })).deletedCount;
    return out;
  }

  /** Group chat keys (`g:<id>`) of the company's groups, active or not. */
  async groupKeysOf(companyId: Ref): Promise<string[]> {
    const ids = await this.model('Group').find({ companyId }, { _id: 1 }).lean<{ _id: unknown }[]>();
    return ids.map((g) => `g:${String(g._id)}`);
  }

  /** Of these phones, the ones no other company knows (as a user, dealer or trade). */
  async onlyIn(companyId: Ref, phones: string[]): Promise<string[]> {
    if (!phones.length) return [];
    const elsewhere = { phone: { $in: phones }, companyId: { $ne: companyId } };
    const seen = new Set<string>();
    for (const name of ['User', 'Dealer', 'Trade'])
      for (const p of await this.model(name).distinct('phone', elsewhere).setOptions(ANY_COMPANY)) seen.add(String(p));
    return phones.filter((p) => !seen.has(p));
  }

  /**
   * Chat records of these phones and conversations (group keys): state, messages, traces, AI log,
   * demo requests, shared PDFs, files sent before signing up. `except`: leave out the records of
   * this company (counted and deleted with the company instead).
   */
  private chatFilters(phones: string[], convs: string[], except?: Ref): [string, Record<string, unknown>][] {
    const keys = [...phones, ...convs];
    const not = (field: string) => (except ? { [field]: { $ne: except } } : {});
    return [
      ['ConversationState', { phone: { $in: phones } }],
      ['MessageLog', { phone: { $in: keys } }],
      ['MessageTrace', { $or: [{ phone: { $in: keys } }, { conv: { $in: keys } }], ...not('who.companyId') }],
      ['LlmCall', { 'who.phone': { $in: phones }, ...not('who.companyId') }],
      ['Lead', { phone: { $in: phones }, ...not('companyId') }],
      ['PdfShare', { phone: { $in: phones }, ...not('companyId') }],
      ['Media', { phone: { $in: phones }, companyId: null }],
    ];
  }

  async countChats(phones: string[], convs: string[], except?: Ref): Promise<CollectionCounts> {
    const out: CollectionCounts = {};
    for (const [name, f] of this.chatFilters(phones, convs, except)) out[name] = await this.model(name).countDocuments(f).setOptions(ANY_COMPANY);
    return out;
  }

  async eraseChats(phones: string[], convs: string[], except?: Ref): Promise<CollectionCounts> {
    const out: CollectionCounts = {};
    for (const [name, f] of this.chatFilters(phones, convs, except)) out[name] = (await this.model(name).deleteMany(f).setOptions(ANY_COMPANY)).deletedCount;
    return out;
  }

  /** Groups this phone is a member of, leaving out `except`'s own groups. */
  countGroupsWith(phone: string, except?: Ref): Promise<number> {
    return this.model('Group')
      .countDocuments({ members: phone, ...(except ? { companyId: { $ne: except } } : {}) })
      .setOptions(ANY_COMPANY);
  }

  /** Takes the phone out of every group it is in. */
  async leaveAllGroups(phone: string): Promise<number> {
    return (
      await this.model('Group')
        .updateMany({ members: phone }, { $pull: { members: phone } })
        .setOptions(ANY_COMPANY)
    ).modifiedCount;
  }
}
