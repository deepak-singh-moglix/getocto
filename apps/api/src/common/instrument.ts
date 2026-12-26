import { Logger } from '@nestjs/common';
import { elapsedMs } from './request-context';

/**
 * Timing lines for service and flow methods, without touching each method:
 *   method: LedgerService.creditImprest: COMPLETED - args: ({"amount":5000,…}) - result: "83acdf6a-…" - total_time: 23.41ms
 *   method: AiService.interpret: FAILED - args: (…) - total_time: 9001.2ms - error: timeout
 * Arguments and results are logged as they are (JSON).
 * Only async methods are timed (sync helpers would only add noise). The wrapper keeps the
 * method's decorator metadata (@Cron and the like), so Nest still finds it.
 */

const log = new Logger('Method');
const DONE = Symbol('octo.instrumented');

type Ctor = { prototype: any; name: string };

/** Wraps every async method on the class's prototype, once. */
export interface InstrumentOptions {
  /** Also log a START line with the inputs (entry points: controllers, HTTP-facing services). */
  start?: boolean;
}

export function instrument(cls: Ctor, opts: InstrumentOptions = {}, name = cls.name.replace(/Impl$/, '')): void {
  const proto = cls.prototype;
  if (!proto || proto[DONE]) return;
  Object.defineProperty(proto, DONE, { value: true });
  for (const key of Object.getOwnPropertyNames(proto)) {
    if (key === 'constructor') continue;
    const desc = Object.getOwnPropertyDescriptor(proto, key);
    if (!desc || typeof desc.value !== 'function') continue;
    const orig = desc.value as (...a: unknown[]) => unknown;
    const wrapped = function (this: unknown, ...args: unknown[]) {
      const t0 = process.hrtime.bigint();
      const shown = () => args.map(show).join(', ');
      if (opts.start) log.log(`method: ${name}.${key}: START - args: (${shown()})`);
      const out = orig.apply(this, args);
      if (!isPromise(out)) return out;
      return out.then(
        (r) => {
          log.log(`method: ${name}.${key}: COMPLETED - args: (${shown()}) - result: ${show(r)} - total_time: ${elapsedMs(t0)}ms`);
          return r;
        },
        (e) => {
          log.warn(`method: ${name}.${key}: FAILED - args: (${shown()}) - total_time: ${elapsedMs(t0)}ms - error: ${(e as Error)?.message ?? e}`);
          throw e;
        },
      );
    };
    copyMetadata(orig, wrapped);
    Object.defineProperty(wrapped, 'name', { value: orig.name });
    Object.defineProperty(proto, key, { ...desc, value: wrapped });
  }
}

/** Instruments the class of every `{ provide, useClass }` and bare class provider, except `skip`. */
export function instrumentProviders(providers: unknown[], skip: Ctor[] = [], startFor: Ctor[] = []): void {
  for (const p of providers) {
    const cls = typeof p === 'function' ? (p as Ctor) : (p as { useClass?: Ctor })?.useClass;
    if (cls && !skip.includes(cls)) instrument(cls, { start: startFor.includes(cls) });
  }
}

function isPromise(v: unknown): v is Promise<unknown> {
  return !!v && typeof (v as Promise<unknown>).then === 'function';
}

function copyMetadata(from: object, to: object) {
  const R = Reflect as unknown as {
    getOwnMetadataKeys?: (t: object) => unknown[];
    getOwnMetadata: (k: unknown, t: object) => unknown;
    defineMetadata: (k: unknown, v: unknown, t: object) => void;
  };
  if (!R.getOwnMetadataKeys) return;
  for (const k of R.getOwnMetadataKeys(from)) R.defineMetadata(k, R.getOwnMetadata(k, from), to);
}

/** One argument or result, in full, as JSON (ids and dates readable; binary data shows only its size; Razorpay key ids masked). */
export function show(v: unknown): string {
  return json(v).replace(/rzp_(test|live)_[A-Za-z0-9]+/g, 'rzp_$1_[redacted]');
}

function json(v: unknown): string {
  const seen = new WeakSet<object>();
  try {
    return JSON.stringify(plain(v, seen)) ?? String(v);
  } catch {
    return String(v);
  }
}

function plain(v: unknown, seen: WeakSet<object>): unknown {
  if (v === null || v === undefined) return v ?? null;
  if (typeof v === 'bigint') return String(v);
  if (typeof v !== 'object') return typeof v === 'function' ? undefined : v;
  if (Buffer.isBuffer(v)) return `<buffer ${Math.round(v.length / 1024)}KB>`;
  if (v instanceof Date) return v.toISOString();
  const o = v as Record<string, any>;
  if (typeof o.toHexString === 'function') return o.toHexString();
  if (seen.has(o)) return '[circular]';
  seen.add(o);
  // Express request: what was asked and what was sent. Response objects carry nothing useful.
  if (o.headers && o.method && (o.url || o.originalUrl)) return { method: o.method, url: o.originalUrl ?? o.url, body: plain(o.body, seen) };
  if (typeof o.setHeader === 'function') return 'res';
  // A chat turn: who, which company, which sites, and the message itself (not the whole state).
  if (o.msg && o.user && o.company && typeof o.reply === 'function') {
    return {
      user: { name: o.user.name, phone: o.user.phone, role: o.user.role },
      company: o.company.name,
      sites: (o.sites ?? []).map((x: any) => x.name),
      lang: o.lang,
      group: o.group?.name,
      msg: plain(o.msg, seen),
    };
  }
  if (typeof o.toObject === 'function') return plain(o.toObject(), seen);
  if (Array.isArray(o)) return o.map((x) => plain(x, seen));
  const r: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(o)) r[k] = plain(x, seen);
  return r;
}
