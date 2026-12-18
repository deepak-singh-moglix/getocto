import type { LoggerService } from '@nestjs/common';
import { mkdirSync, accessSync, constants } from 'fs';
import { isAbsolute, join } from 'path';
import { createLogger, format, Logger, transports } from 'winston';
import DailyRotateFile from 'winston-daily-rotate-file';
import { findRepoRoot } from './util';
import { config } from '../config';

/**
 * Logging with Winston. Files go to LOG_DIR (production: /var/log/getocto), one file per day,
 * older days compressed to .gz:
 *   app-YYYY-MM-DD.log     everything the app logs (info and up)       → app.log points at today's
 *   error-YYYY-MM-DD.log   warnings and errors only                    → error.log
 *   access-YYYY-MM-DD.log  one JSON line per HTTP request              → access.log
 * The console (journalctl on the server) still gets the app log.
 */

const IST = 'Asia/Kolkata';
const stamp = () => new Date().toLocaleString('sv-SE', { timeZone: IST }).replace(' ', 'T') + '+05:30';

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
  return new DailyRotateFile({
    dirname: dir,
    filename: `${name}-%DATE%.log`,
    datePattern: opts.datePattern ?? 'YYYY-MM-DD',
    zippedArchive: true, // finished days are gzip-compressed
    maxSize: '100m', // a very busy day splits into .1, .2 … instead of one huge file
    maxFiles: keep,
    createSymlink: true,
    symlinkName: `${name}.log`, // always the current file: tail -f /var/log/getocto/access.log
    auditFile: join(dir, `.${name}-audit.json`),
    level,
    utc: false,
  });
}

const lineFormat = format.combine(format.timestamp({ format: stamp }), format.errors({ stack: true }), format.json());

export function createLoggers(opts: RotateOptions = {}) {
  const dir = logDir();
  const keep = { app: '30d', error: '90d', access: '30d', ...opts.keep };
  const console = new transports.Console({
    format: format.combine(
      format.timestamp({ format: stamp }),
      format.printf(
        ({ timestamp, level, message, context, stack }) =>
          `${timestamp} ${level.toUpperCase().padEnd(5)} ${context ? `[${context}] ` : ''}${message}${stack ? `\n${stack}` : ''}`,
      ),
    ),
  });
  const app = createLogger({
    level: config.log.level,
    format: lineFormat,
    transports: dir ? [console, rotating(dir, 'app', keep.app, 'info', opts), rotating(dir, 'error', keep.error, 'warn', opts)] : [console],
  });
  const access = createLogger({
    level: 'info',
    format: lineFormat,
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
      // Any other signed token in a path segment (base64url payload "eyJ…" + "." + signature).
      .replace(/\/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '/[redacted]')
      .replace(/([?&](?:token|code|hub\.verify_token|access_token|password)=)[^&#]*/gi, '$1[redacted]')
  );
}

/** Express middleware: one access-log line per request, written when the response finishes. */
export function accessLog(access: Logger) {
  return (req: any, res: any, next: () => void) => {
    const start = process.hrtime.bigint();
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      access.info('http', {
        method: req.method,
        url: safeUrl(req.originalUrl ?? req.url),
        status: res.statusCode,
        ms: Math.round(ms * 10) / 10,
        bytes: Number(res.getHeader('content-length')) || undefined,
        ip: String(req.headers['x-forwarded-for'] ?? req.socket?.remoteAddress ?? '')
          .split(',')[0]
          .trim(),
        ua: req.headers['user-agent'],
        ref: req.headers['referer'],
      });
    });
    next();
  };
}
