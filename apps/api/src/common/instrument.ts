import { Logger } from '@nestjs/common';
import { elapsedMs } from './request-context';

/**
 * Timing lines for service and flow methods, without touching each method:
 *   method: ExpenseFlow.capture: COMPLETED - args: (turn(Ramesh), {intent,amount}) - total_time: 23.41ms
 *   method: AiService.interpret: FAILED - args: (…) - total_time: 9001.2ms - error: timeout
 * Only async methods are timed (sync helpers would only add noise). The wrapper keeps the
 * method's decorator metadata (@Cron and the like), so Nest still finds it.
 */

const log = new Logger('Method');
/** Methods whose arguments are credentials (passwords, OTP codes, signed links): never logged. */
const SECRET_METHOD = /login|otp|password|secret|token|magic|verify|sign/i;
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
      const shown = () => (SECRET_METHOD.test(key) ? '[redacted]' : args.map(brief).join(', '));
      if (opts.start) log.log(`method: ${name}.${key}: START - args: (${shown()})`);
      const out = orig.apply(this, args);
      if (!isPromise(out)) return out;
      return out.then(
        (r) => {
          log.log(`method: ${name}.${key}: COMPLETED - args: (${shown()}) - total_time: ${elapsedMs(t0)}ms`);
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

/** Phone numbers keep only their last 4 digits in logs. */
export const maskPhones = (s: string) => s.replace(/\+?\d{10,13}/g, (m) => `…${m.slice(-4)}`);

/** A short, safe picture of one argument: no message text, no phone numbers, no buffers. */
export function brief(v: unknown): string {
  if (v === null || v === undefined) return String(v);
  if (typeof v === 'string') {
    if (/^eyJ[\w-]+\./.test(v)) return '[token]';
    const s = maskPhones(v);
    return JSON.stringify(s.length > 40 ? `${s.slice(0, 40)}…` : s);
  }
  if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'bigint') return String(v);
  if (typeof v === 'function') return 'fn';
  if (Buffer.isBuffer(v)) return `<buffer ${Math.round(v.length / 1024)}KB>`;
  if (v instanceof Date) return v.toISOString();
  if (Array.isArray(v)) return `[${v.length}]`;
  const o = v as Record<string, any>;
  if (typeof o.toHexString === 'function') return o.toHexString();
  // Express request / response objects: their bodies would be noise.
  if (o.headers && o.method && (o.url || o.originalUrl)) return 'req';
  if (typeof o.setHeader === 'function') return 'res';
  // A chat turn: who sent it is enough.
  if (o.msg && o.user && o.company) return `turn(${o.user.name ?? 'user'})`;
  if (o._id) return `${o.name ? `${maskPhones(String(o.name))}#` : '#'}${String(o._id).slice(-6)}`;
  const keys = Object.keys(o);
  return `{${keys.slice(0, 4).join(',')}${keys.length > 4 ? ',…' : ''}}`;
}
