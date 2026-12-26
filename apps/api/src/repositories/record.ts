import { Types } from 'mongoose';

/*
 * Records: what repositories hand out and take in. Mongo stores ids as ObjectIds; the rest of
 * the app sees plain objects with `id: string` and every reference as a string. The conversion
 * happens here only, so a different database means rewriting the repositories, not their callers.
 */

const isOid = (v: unknown): v is Types.ObjectId => v instanceof Types.ObjectId || (v as { _bsontype?: string })?._bsontype === 'ObjectId';

/** Turns ObjectIds anywhere in a value into strings (dates, buffers and the like are kept). */
export function plain(v: unknown): unknown {
  if (v === null || typeof v !== 'object') return v;
  if (isOid(v)) return v.toHexString();
  if (Array.isArray(v)) return v.map(plain);
  if (v instanceof Date || Buffer.isBuffer(v) || ArrayBuffer.isView(v)) return v;
  const proto = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) return v;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) out[k] = plain(x);
  return out;
}

/** A stored document (lean or not) as a record: `_id` becomes `id`, ObjectIds become strings, `__v` goes. */
export function toRecord<T>(doc: unknown): T {
  const o = doc && typeof (doc as { toObject?: unknown }).toObject === 'function' ? (doc as { toObject(): object }).toObject() : doc;
  const { _id, __v, ...rest } = (o ?? {}) as Record<string, unknown>;
  const r = plain(rest) as Record<string, unknown>;
  return (_id === undefined ? r : { id: isOid(_id) ? _id.toHexString() : _id, ...r }) as T;
}

/** A record (or patch) on its way in: `id` becomes `_id` (Mongoose casts the string). */
export function toStored(rec: object): Record<string, unknown> {
  const { id, ...rest } = rec as Record<string, unknown>;
  return id === undefined ? rest : { _id: id, ...rest };
}

/** The ObjectId of a record id (aggregates don't cast strings). */
export const oid = (id: string): Types.ObjectId => new Types.ObjectId(id);
export const oids = (ids: string[]): Types.ObjectId[] => ids.map(oid);

/** A fresh record id, for callers that need it before the insert (e.g. a company and its owner). */
export const newId = (): string => new Types.ObjectId().toHexString();

/** Whether a string from outside (a URL, a button payload) can be a record id. */
export const isRecordId = (s: unknown): s is string => typeof s === 'string' && /^[a-f\d]{24}$/i.test(s);

/**
 * Rows of a $group as records: the group key's fields are spread into the row (or, for a
 * single-value key, put under `key`), ObjectIds become strings.
 */
export function groupRows<R>(rows: { _id: unknown }[], key = 'key'): R[] {
  return rows.map(({ _id, ...rest }) => {
    const k = _id && typeof _id === 'object' && !isOid(_id) ? (_id as object) : { [key]: _id };
    return plain({ ...k, ...rest }) as R;
  });
}
