import { Model } from 'mongoose';

/**
 * Data access for one MongoDB collection. Services and flows talk to a repository, never to a
 * Mongoose model: the model is injected here only, so how a collection is stored can change
 * in one place.
 *
 * The common Mongoose operations are passed straight through (same arguments, same chainable
 * queries: .sort().limit().lean(), .setOptions(ANY_COMPANY)). They are bound, not wrapped, so the
 * company guard in core/tenancy.ts still names the file that built the query.
 *
 * A query used in more than one place, or one with a business meaning, gets a named method in
 * the collection's own repository (see LeadRepository), so callers read as what they want.
 */
export abstract class BaseRepository<T> {
  readonly find: Model<T>['find'];
  readonly findOne: Model<T>['findOne'];
  readonly findById: Model<T>['findById'];
  readonly findOneAndUpdate: Model<T>['findOneAndUpdate'];
  readonly findByIdAndUpdate: Model<T>['findByIdAndUpdate'];
  readonly create: Model<T>['create'];
  readonly insertMany: Model<T>['insertMany'];
  readonly updateOne: Model<T>['updateOne'];
  readonly updateMany: Model<T>['updateMany'];
  readonly deleteOne: Model<T>['deleteOne'];
  readonly deleteMany: Model<T>['deleteMany'];
  readonly countDocuments: Model<T>['countDocuments'];
  readonly exists: Model<T>['exists'];
  readonly distinct: Model<T>['distinct'];
  readonly aggregate: Model<T>['aggregate'];
  readonly bulkWrite: Model<T>['bulkWrite'];

  protected constructor(protected readonly model: Model<T>) {
    this.find = model.find.bind(model) as Model<T>['find'];
    this.findOne = model.findOne.bind(model) as Model<T>['findOne'];
    this.findById = model.findById.bind(model) as Model<T>['findById'];
    this.findOneAndUpdate = model.findOneAndUpdate.bind(model) as Model<T>['findOneAndUpdate'];
    this.findByIdAndUpdate = model.findByIdAndUpdate.bind(model) as Model<T>['findByIdAndUpdate'];
    this.create = model.create.bind(model) as Model<T>['create'];
    this.insertMany = model.insertMany.bind(model) as Model<T>['insertMany'];
    this.updateOne = model.updateOne.bind(model) as Model<T>['updateOne'];
    this.updateMany = model.updateMany.bind(model) as Model<T>['updateMany'];
    this.deleteOne = model.deleteOne.bind(model) as Model<T>['deleteOne'];
    this.deleteMany = model.deleteMany.bind(model) as Model<T>['deleteMany'];
    this.countDocuments = model.countDocuments.bind(model) as Model<T>['countDocuments'];
    this.exists = model.exists.bind(model) as Model<T>['exists'];
    this.distinct = model.distinct.bind(model) as Model<T>['distinct'];
    this.aggregate = model.aggregate.bind(model) as Model<T>['aggregate'];
    this.bulkWrite = model.bulkWrite.bind(model) as Model<T>['bulkWrite'];
  }
}
