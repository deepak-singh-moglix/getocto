import { Model } from 'mongoose';
import { toRecord, toStored } from './record';

/** What a caller gives to insert: the record's fields, its `id` only when chosen up front. */
export type NewRecord<T> = Partial<T> & { id?: string };

/**
 * Data access for one MongoDB collection. Services and flows talk to a repository, never to a
 * Mongoose model: the model is injected here only, so how a collection is stored can change
 * in one place.
 *
 * Reads and updates are named methods in the collection's own repository (siteRepo.activeOf,
 * entries.search, sheets.claimForPayment…), written with `this.model`, so callers read as what
 * they want and every filter — the companyId one above all — lives next to its collection.
 * Only plain inserts are passed straight through.
 *
 * Everything that leaves a repository is a plain record (record.ts): `id: string`, references
 * as strings, never a Mongoose document or ObjectId. Ids come in as strings too.
 *
 * The company guard (core/tenancy.ts) reports a query as "repositories/x.repository.js:N ←
 * the caller", so a missing companyId still points at the code that asked.
 */
export abstract class BaseRepository<T> {
  protected constructor(protected readonly model: Model<T>) {}

  /** Inserts one record; returns it as stored (defaults and timestamps filled in). */
  async create(rec: NewRecord<T>): Promise<T> {
    return toRecord<T>(await this.model.create(toStored(rec) as never));
  }

  /** Inserts several records; returns them as stored. */
  async insertMany(recs: NewRecord<T>[]): Promise<T[]> {
    const docs = await this.model.insertMany(recs.map(toStored) as never[]);
    return docs.map((d) => toRecord<T>(d));
  }

  /** One record from a query (null when none). `R` narrows it for projections. */
  protected async one<R = T>(q: PromiseLike<unknown>): Promise<R | null> {
    const d = await q;
    return d ? toRecord<R>(d) : null;
  }

  /** The records of a query. */
  protected async many<R = T>(q: PromiseLike<unknown[]>): Promise<R[]> {
    return (await q).map((d) => toRecord<R>(d));
  }
}
