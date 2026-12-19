import { Model } from 'mongoose';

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
 * The company guard (core/tenancy.ts) reports a query as "repositories/x.repository.js:N ←
 * the caller", so a missing companyId still points at the code that asked.
 */
export abstract class BaseRepository<T> {
  readonly create: Model<T>['create'];
  readonly insertMany: Model<T>['insertMany'];

  protected constructor(protected readonly model: Model<T>) {
    this.create = model.create.bind(model) as Model<T>['create'];
    this.insertMany = model.insertMany.bind(model) as Model<T>['insertMany'];
  }
}
