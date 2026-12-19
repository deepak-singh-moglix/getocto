import { Logger } from '@nestjs/common';
import { appendFileSync } from 'fs';
import mongoose, { Query, Schema } from 'mongoose';
import { config } from '../config';

/**
 * One customer must never see another's data. Every query on a collection that belongs to a
 * company (it has a companyId) must say which company it is for: `companyId` in the filter
 * (or in the first $match of an aggregate). Queries that are cross-company on purpose say so:
 *
 *   this.model.find({ _id }).setOptions(ANY_COMPANY)              // in a repository: platform admin, sign-in
 *   this.model.aggregate([...]).option(ANY_COMPANY)
 *
 * TENANT_GUARD: strict (throw; default in dev and tests) · warn (log to error.log; default in
 * production) · off.
 */
export const ANY_COMPANY = { anyCompany: true } as const;

type Mode = 'strict' | 'warn' | 'off' | 'report';
const log = new Logger('Tenancy');

const mode = (): Mode => config.tenantGuard.mode;

const QUERY_OPS = [
  'find',
  'findOne',
  'countDocuments',
  'distinct',
  'updateOne',
  'updateMany',
  'deleteOne',
  'deleteMany',
  'findOneAndUpdate',
  'findOneAndDelete',
  'findOneAndReplace',
  'replaceOne',
] as const;

export class TenancyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TenancyError';
  }
}

/*
 * Mongoose runs the checks below later, from its own async code, where the caller is no longer
 * on the stack. So the caller is noted when the query is built (synchronously, in our code).
 */
const AT = Symbol('octoQueryAt');
let patched = false;
function noteCallers() {
  if (patched) return;
  patched = true;
  const Q = mongoose.Query.prototype as any;
  for (const op of QUERY_OPS) {
    const orig = Q[op];
    if (typeof orig !== 'function') continue;
    Q[op] = function (this: any, ...args: unknown[]) {
      if (this[AT] === undefined && mode() !== 'off') this[AT] = caller(new Error().stack);
      return orig.apply(this, args);
    };
  }
  const A = mongoose.Aggregate.prototype as any;
  const model = A.model;
  A.model = function (this: any, ...args: unknown[]) {
    if (args.length && this[AT] === undefined && mode() !== 'off') this[AT] = caller(new Error().stack);
    return model.apply(this, args);
  };
}

/** Mongoose plugin for company-owned collections. */
export function companyScoped(schema: Schema, opts: { model: string }) {
  noteCallers();
  for (const op of QUERY_OPS) {
    schema.pre(op as any, function (this: Query<unknown, unknown>) {
      if (this.getOptions()?.anyCompany) return;
      if (hasCompany(this.getFilter())) return;
      violation(opts.model, op, this.getFilter(), (this as any)[AT]);
    });
  }
  schema.pre('aggregate', function () {
    if ((this.options as any)?.anyCompany) return;
    const first = this.pipeline()[0] as any;
    if (first?.$match && hasCompany(first.$match)) return;
    violation(opts.model, 'aggregate', first?.$match ?? first ?? {}, (this as any)[AT]);
  });
}

/** Whether a query filter names a company (top level or inside $and). */
export function hasCompany(filter: any): boolean {
  if (!filter || typeof filter !== 'object') return false;
  if (filter.companyId !== undefined && filter.companyId !== null) return true;
  return Array.isArray(filter.$and) && filter.$and.some(hasCompany);
}

function violation(model: string, op: string, filter: unknown, at?: string) {
  const m = mode();
  if (m === 'off') return;
  const where = at ?? 'unknown';
  const msg = `${model}.${op} without companyId (${where}): ${safe(filter)}`;
  if (m === 'strict') throw new TenancyError(msg);
  if (m === 'report' && config.tenantGuard.reportFile) {
    appendFileSync(config.tenantGuard.reportFile, JSON.stringify({ model, op, where }) + '\n');
    return;
  }
  log.error(msg);
}

/**
 * The first stack frame in our own code, e.g. "flows/indent.flow.js:88". A query in a named
 * repository method also names who called it: "repositories/site.repository.js:30 ← flows/indent.flow.js:141".
 */
function caller(stack = ''): string {
  const frames: string[] = [];
  for (const l of stack.split('\n').slice(1)) {
    const m = l.match(/[/\\](?:dist|src)[/\\](.+?\.[jt]s):(\d+)/);
    if (!m || m[1].includes('tenancy') || l.includes('node_modules')) continue;
    const at = `${m[1]}:${m[2]}`;
    if (m[1].includes('base.repository')) continue;
    if (!m[1].startsWith('repositories')) return frames.length ? `${frames[0]} ← ${at}` : at;
    if (!frames.length) frames.push(at);
  }
  return frames[0] ?? 'unknown';
}

function safe(v: unknown) {
  try {
    return JSON.stringify(v).slice(0, 300);
  } catch {
    return String(v);
  }
}
