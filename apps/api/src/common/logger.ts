import type { LoggerService } from '@nestjs/common';
import { mkdirSync, accessSync, constants } from 'fs';
import { isAbsolute, join } from 'path';
import { createLogger, format, Logger, transports } from 'winston';
import DailyRotateFile from 'winston-daily-rotate-file';
import { findRepoRoot } from './util';
import { config } from '../config';
import { elapsedMs, newRequestId, requestId, withRequest } from './request-context';

/**
 * Logging with Winston. Files go to LOG_DIR (production: /var/log/getocto), one file per day,
 * older days compressed to .gz:
 *   app-YYYY-MM-DD.log     everything the app logs (info and up)       → app.log points at today's
 *   error-YYYY-MM-DD.log   warnings and errors only                    → error.log
 *   access-YYYY-MM-DD.log  one JSON line per HTTP request              → access.log
 * The console (journalctl on the server) still gets the app log. App lines are plain text, one
 * request id per line, so `grep octo-wa-XYZ app.log` shows one chat message start to finish:
 *   2026-12-23 17:00:18.722 [info] [octo-wa-OyIeJjNGm5_rX32x4kWV4]: [Turn] turn: START - from: …2007 - type: text
 */

const IST_OFFSET_MS = 330 * 60_000;
/** IST wall clock with milliseconds: 2026-12-23 17:00:18.722 */
export const stamp = (d = new Date()) => new Date(d.getTime() + IST_OFFSET_MS).toISOString().replace('T', ' ').slice(0, 23);

/** Where log files go, or null to log to the console only. */
export function logDir(): string | null {
  const raw = config.log.dir || (config.isProd ? '/var/log/getocto' : 'data/logs');
  if (!raw || raw === 'off') return null;
  const dir = isAbsolute(raw) ? raw : join(findRepoRoot(), raw);
  try {
    mkdirSync(dir, { recursive: true });
    accessSync(dir, constants.W_OK);
    return dir;
  } catch {
    // Never crash because of logging: fall back to the console and say why.
    console.error(`[logger] Cannot write to ${dir}; logging to the console only. Create it and give the app user write access.`);
    return null;
  }
}

export interface RotateOptions {
  /** moment.js pattern that decides how often a new file starts (default: daily). */
  datePattern?: string;
  /** How long rotated files are kept, e.g. '30d' or a file count. */
  keep?: { app?: string; error?: string; access?: string };
}

function rotating(dir: string, name: string, keep: string, level: string, opts: RotateOptions) {
  const t = new DailyRotateFile({
    dirname: dir,
    filename: `${name}-%DATE%.log`,
    datePattern: opts.datePattern ?? 'YYYY-MM-DD',
    zippedArchive: true, // finished days are gzip-compressed
    // No size split: one file per day, so app.log keeps pointing at the file being written.
    maxFiles: keep,
    createSymlink: true,
    symlinkName: `${name}.log`, // always the current file: tail -f /var/log/getocto/access.log
    auditFile: join(dir, `.${name}-audit.json`),
    level,
    utc: false,
  });
  watchFile(t, `${dir}/${name}.log`);
  return t;
}

/**
 * A file that cannot be written (disk full, permissions, the folder removed) must not go quiet:
 * say why on the console (journalctl) and keep the app running. A new file starts with the next day.
 */
function watchFile(t: DailyRotateFile, path: string) {
  let last = 0;
  const report = (e: Error) => {
    if (Date.now() - last < 60_000) return; // once a minute is enough
    last = Date.now();
    process.stderr.write(`${stamp()} [error] [-]: [Logger] cannot write ${path}: ${e?.message ?? e}\n`);
  };
  t.on('error', report);
  // The file stream's own errors (ENOSPC, EACCES) are not passed on by the transport.
  (t as unknown as { logStream?: NodeJS.EventEmitter }).logStream?.on('error', report);
  t.on('new', (file: string) => process.stdout.write(`${stamp()} [info] [-]: [Logger] writing ${file}\n`));
}

/** Stamps the request id of the work in progress (HTTP request, chat message, job) on the entry. */
const withRid = format((info) => {
  info.rid ??= requestId();
  return info;
});

/** `2026-12-23 17:00:18.722 [info] [octo-wa-…]: [Router] message` (then the stack, for errors). */
export function formatLine(i: { timestamp?: unknown; level: string; message: unknown; context?: unknown; stack?: unknown; rid?: unknown }): string {
  return `${i.timestamp} [${i.level}] [${i.rid ?? '-'}]: ${i.context ? `[${i.context}] ` : ''}${i.message}${i.stack ? `\n${i.stack}` : ''}`;
}

const lineFormat = format.combine(withRid(), format.timestamp({ format: () => stamp() }), format.errors({ stack: true }), format.printf(formatLine as any));
const jsonFormat = format.combine(withRid(), format.timestamp({ format: () => stamp() }), format.json());

export function createLoggers(opts: RotateOptions = {}) {
  const dir = logDir();
  const keep = { app: '30d', error: '90d', access: '30d', ...opts.keep };
  const console = new transports.Console({ format: lineFormat });
  const app = createLogger({
    level: config.log.level,
    format: lineFormat,
    transports: dir ? [console, rotating(dir, 'app', keep.app, 'info', opts), rotating(dir, 'error', keep.error, 'warn', opts)] : [console],
  });
  const access = createLogger({
    level: 'info',
    format: jsonFormat,
    // Access lines stay out of the console so journalctl shows what the app is doing.
    transports: dir ? [rotating(dir, 'access', keep.access, 'info', opts)] : [new transports.Console({ silent: true })],
  });
  return { app, access, dir };
}

/** Lets Nest's Logger (used across the app) write through Winston. */
export class WinstonNestLogger implements LoggerService {
  constructor(private readonly w: Logger) {}
  private ctx(params: unknown[]) {
    const last = params[params.length - 1];
    return typeof last === 'string' ? last : undefined;
  }
  log(message: any, ...params: unknown[]) {
    this.w.info(String(message), { context: this.ctx(params) });
  }
  warn(message: any, ...params: unknown[]) {
    this.w.warn(String(message), { context: this.ctx(params) });
  }
  error(message: any, ...params: unknown[]) {
    // Nest calls error(message, stack, context) or error(message, context).
    const strs = params.filter((p): p is string => typeof p === 'string');
    const stack = strs.find((s) => s.includes('\n')) ?? (message instanceof Error ? message.stack : undefined);
    const context = strs.filter((s) => s !== stack).pop();
    this.w.error(message instanceof Error ? message.message : String(message), { context, stack });
  }
  debug(message: any, ...params: unknown[]) {
    this.w.debug(String(message), { context: this.ctx(params) });
  }
  verbose(message: any, ...params: unknown[]) {
    this.w.verbose(String(message), { context: this.ctx(params) });
  }
}

/** Secrets that must never reach a log file: magic links, khata links, ?token=, and the like. */
export function safeUrl(url: string): string {
  return (
    url
      .replace(/^\/(d|k)\/[^/?#]+/, '/$1/[redacted]')
      .replace(/^\/api\/public\/khata\/[^/?#]+/, '/api/public/khata/[redacted]')
      .replace(/^\/api\/s\/[^/?#]+/, '/api/s/[redacted]')
      // Any other signed token in a path segment (base64url payload "eyJ…" + "." + signature).
      .replace(/\/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '/[redacted]')
      .replace(/([?&](?:token|code|hub\.verify_token|access_token|password)=)[^&#]*/gi, '$1[redacted]')
  );
}

const clientIp = (req: any) =>
  String(req.headers['x-forwarded-for'] ?? req.socket?.remoteAddress ?? '')
    .split(',')[0]
    .trim();

/** API calls get START / COMPLETED lines; the website, assets and the live event stream don't. */
const isLoggedPath = (url: string) => url.startsWith('/api/') && !url.startsWith('/api/web/stream');

/**
 * Express middleware, first in the chain: gives the request its id (or the caller's X-Request-Id),
 * runs the rest of the request under it, and logs API calls in and out:
 *   method: POST /api/web/messages: START - ip: 52.66.33.204
 *   method: POST /api/web/messages: COMPLETED - status: 201 - total_time: 41.2ms
 */
export function requestLog(app: Logger) {
  return (req: any, res: any, next: () => void) => {
    const given = String(req.headers['x-request-id'] ?? '');
    const id = /^[\w.-]{8,80}$/.test(given) ? given : newRequestId('api');
    res.setHeader('X-Request-Id', id);
    withRequest(id, () => {
      const url = safeUrl(req.originalUrl ?? req.url);
      if (isLoggedPath(url)) {
        const t0 = process.hrtime.bigint();
        const path = url.split('?')[0];
        app.info(`method: ${req.method} ${path}: START - ip: ${clientIp(req)}`, { context: 'Http' });
        res.on('finish', () => {
          const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
          app.log(level, `method: ${req.method} ${path}: COMPLETED - status: ${res.statusCode} - total_time: ${elapsedMs(t0)}ms`, { context: 'Http', rid: id });
        });
      }
      next();
    });
  };
}

/** Express middleware: one access-log line per request, written when the response finishes. */
export function accessLog(access: Logger) {
  return (req: any, res: any, next: () => void) => {
    const start = process.hrtime.bigint();
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      access.info('http', {
        rid: res.getHeader('x-request-id'),
        method: req.method,
        url: safeUrl(req.originalUrl ?? req.url),
        status: res.statusCode,
        ms: Math.round(ms * 10) / 10,
        bytes: Number(res.getHeader('content-length')) || undefined,
        ip: clientIp(req),
        ua: req.headers['user-agent'],
        ref: req.headers['referer'],
      });
    });
    next();
  };
}
