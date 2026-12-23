import { AsyncLocalStorage } from 'async_hooks';
import { randomBytes } from 'crypto';

/**
 * The id of the work in progress (an HTTP request, one WhatsApp message, a scheduled job),
 * carried through async calls so every log line it writes says which one it belongs to:
 *   2026-12-23 17:00:18.722 [info] [octo-wa-OyIeJjNGm5_rX32x4kWV4]: …
 */
interface RequestContext {
  id: string;
}

const als = new AsyncLocalStorage<RequestContext>();

const ID_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';

/** `octo-<kind>-<21 url-safe chars>`; kind: api (HTTP), wa (a chat message), job (scheduler). */
export function newRequestId(kind: 'api' | 'wa' | 'job'): string {
  const bytes = randomBytes(21);
  let id = '';
  for (const b of bytes) id += ID_CHARS[b & 63];
  return `octo-${kind}-${id}`;
}

/** The current request id, or null outside any request (startup, timers). */
export function requestId(): string | null {
  return als.getStore()?.id ?? null;
}

/** Runs `fn` (and everything it awaits) under the request id. */
export function withRequest<T>(id: string, fn: () => T): T {
  return als.run({ id }, fn);
}

/** Milliseconds since `t0` (from `process.hrtime.bigint()`), rounded to 0.01. */
export function elapsedMs(t0: bigint): number {
  return Math.round(Number(process.hrtime.bigint() - t0) / 1e4) / 100;
}
