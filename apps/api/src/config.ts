import { ENV_FILE, ENV_FILE_KEYS } from './env';

/**
 * Every setting OCTO reads, in one place, typed and checked once at startup. The rest of the
 * code reads `config.x`, never process.env. A wrong value (PORT=abc, MEDIA_STORAGE=s4) stops the
 * server with one message listing every problem; a name in .env that OCTO does not know (a typo
 * like LLM_PRICE_GATEWAY_INPUT) is a warning that names the closest real setting.
 * Documented in .env.example.
 */

const LOG_LEVELS = ['error', 'warn', 'info', 'http', 'verbose', 'debug', 'silly'] as const;
const TENANT_MODES = ['strict', 'warn', 'off', 'report'] as const;

const known = new Set<string>(['NODE_ENV', 'ENV_FILE', 'NODE_OPTIONS']);
const errors: string[] = [];
const warnings: string[] = [];

function raw(name: string): string | undefined {
  known.add(name);
  const v = process.env[name];
  return v === undefined || v.trim() === '' ? undefined : v.trim();
}
function str(name: string): string | null;
function str(name: string, fallback: string): string;
function str(name: string, fallback: string | null = null) {
  return raw(name) ?? fallback;
}
function num(name: string, fallback: number, opts: { min?: number; int?: boolean } = {}): number {
  const v = raw(name);
  if (v === undefined) return fallback;
  const n = Number(v);
  if (!Number.isFinite(n) || (opts.int && !Number.isInteger(n)) || (opts.min !== undefined && n < opts.min)) {
    errors.push(`${name}=${v} is not ${opts.int ? 'a whole number' : 'a number'}${opts.min !== undefined ? ` ≥ ${opts.min}` : ''}`);
    return fallback;
  }
  return n;
}
function bool(name: string, fallback: boolean): boolean {
  const v = raw(name)?.toLowerCase();
  if (v === undefined) return fallback;
  if (['true', '1', 'yes', 'on'].includes(v)) return true;
  if (['false', '0', 'no', 'off'].includes(v)) return false;
  errors.push(`${name}=${v} should be true or false`);
  return fallback;
}
function oneOf<T extends string>(name: string, values: readonly T[], fallback: T): T {
  const v = raw(name)?.toLowerCase();
  if (v === undefined) return fallback;
  if ((values as readonly string[]).includes(v)) return v as T;
  errors.push(`${name}=${v} should be one of: ${values.join(', ')}`);
  return fallback;
}
function optionalOneOf<T extends string>(name: string, values: readonly T[]): T | null {
  const v = raw(name);
  if (v === undefined) return null;
  return oneOf(name, values, values[0]);
}

function build() {
  const env = process.env.NODE_ENV?.trim() || 'development';
  const isProd = env === 'production';
  const port = num('PORT', 3000, { int: true, min: 1 });
  const llmTimeout = raw('LLM_TIMEOUT_MS') === undefined ? null : num('LLM_TIMEOUT_MS', 30000, { min: 1000 });
  known.add('LLM_TIMEOUT_MS');

  let s3Prefix = str('MEDIA_S3_PREFIX', 'media/');
  if (s3Prefix && !s3Prefix.endsWith('/')) s3Prefix += '/';

  const c = {
    env,
    isProd,
    port,
    mongoUri: str('MONGO_URI', 'mongodb://127.0.0.1:27017/octo'),
    /** The real domain, for links sent on WhatsApp and in pages. */
    publicUrl: str('PUBLIC_URL')?.replace(/\/$/, '') ?? null,
    auth: {
      secret: str('AUTH_SECRET'),
      adminUsername: str('ADMIN_USERNAME', 'admin'),
      adminPassword: str('ADMIN_PASSWORD', ''),
    },
    devTools: bool('DEV_TOOLS', false),
    schedulerEnabled: bool('SCHEDULER_ENABLED', true),
    log: {
      /** null = default (/var/log/getocto in production, data/logs locally); "off" = console only. */
      dir: str('LOG_DIR'),
      level: oneOf('LOG_LEVEL', LOG_LEVELS, 'info'),
    },
    tenantGuard: {
      mode: oneOf('TENANT_GUARD', TENANT_MODES, isProd ? 'warn' : 'strict'),
      /** Only for mode "report": where to write the list (used while auditing queries). */
      reportFile: str('TENANT_GUARD_REPORT'),
    },
    media: {
      dir: str('MEDIA_DIR', 'data/media'),
      storage: oneOf('MEDIA_STORAGE', ['disk', 's3'] as const, 'disk'),
      s3: {
        bucket: str('MEDIA_S3_BUCKET'),
        prefix: s3Prefix,
        region: str('MEDIA_S3_REGION') ?? str('AWS_REGION') ?? 'ap-south-1',
        /** Only for S3-compatible services and tests. */
        endpoint: str('MEDIA_S3_ENDPOINT'),
      },
    },
    /** OpenAI-compatible gateway (Qwen) for text. */
    llm: {
      apiKey: str('LLM_API_KEY'),
      baseUrl: str('LLM_BASE_URL', 'https://os.vanikedge.ai/gateway/v1'),
      model: str('LLM_MODEL', 'qwen3.8-27b-fp8'),
      vision: bool('LLM_VISION', false),
      timeoutMs: llmTimeout ?? 30000,
    },
    /** Gemini for voice notes and photos. */
    gemini: {
      apiKey: str('GEMINI_API_KEY'),
      model: str('GEMINI_MODEL', 'gemini-2.5-flash'),
      baseUrl: str('GEMINI_BASE_URL'),
      timeoutMs: llmTimeout ?? 45000,
    },
    /** USD per million tokens, for the AI usage page. */
    prices: {
      usdInr: num('USD_INR', 85, { min: 1 }),
      gemini: {
        input: num('LLM_PRICE_GEMINI_INPUT_PER_M', 0.3, { min: 0 }),
        audio: num('LLM_PRICE_GEMINI_AUDIO_PER_M', 1.0, { min: 0 }),
        cached: num('LLM_PRICE_GEMINI_CACHED_PER_M', 0.03, { min: 0 }),
        output: num('LLM_PRICE_GEMINI_OUTPUT_PER_M', 2.5, { min: 0 }),
      },
      gateway: {
        input: num('LLM_PRICE_GATEWAY_INPUT_PER_M', 0, { min: 0 }),
        output: num('LLM_PRICE_GATEWAY_OUTPUT_PER_M', 0, { min: 0 }),
        /** null = same as input. */
        cached: raw('LLM_PRICE_GATEWAY_CACHED_PER_M') === undefined ? null : num('LLM_PRICE_GATEWAY_CACHED_PER_M', 0, { min: 0 }),
      },
    },
    whatsapp: whatsappConfig(),
    /** Where replies go for a phone that never messaged: the web simulator or WhatsApp. */
    defaultChannel: oneOf('DEFAULT_CHANNEL', ['web', 'whatsapp'] as const, 'web'),
    /** "Chat on WhatsApp" number on the website. */
    siteWhatsapp: str('SITE_WHATSAPP'),
    /** Phones (comma-separated) told about new website leads. */
    leadsNotifyPhone: str('LEADS_NOTIFY_PHONE'),
    razorpay: razorpayConfig(),
  };

  crossCheck(c, isProd);
  return c;
}

/** WhatsApp Cloud API. On only when the phone number id and access token are both set. */
function whatsappConfig() {
  return {
    phoneNumberId: str('WA_PHONE_NUMBER_ID'),
    accessToken: str('WA_ACCESS_TOKEN'),
    verifyToken: str('WA_VERIFY_TOKEN'),
    appSecret: str('WA_APP_SECRET'),
    graphVersion: str('WA_GRAPH_VERSION', 'v23.0'),
    /** Meta Graph API; tests point it at a local stand-in. */
    graphUrl: str('WA_GRAPH_URL', 'https://graph.facebook.com').replace(/\/$/, ''),
  };
}

/** Razorpay (subscriptions). Billing is on only when both API keys are set. */
function razorpayConfig() {
  const keyId = str('RAZORPAY_KEY_ID');
  const keySecret = str('RAZORPAY_KEY_SECRET');
  return {
    keyId,
    keySecret,
    webhookSecret: str('RAZORPAY_WEBHOOK_SECRET'),
    /** Only for tests (a local stand-in for Razorpay). */
    apiUrl: str('RAZORPAY_API_URL', 'https://api.razorpay.com/v1').replace(/\/$/, ''),
    enabled: !!(keyId && keySecret),
    testMode: !!keyId?.startsWith('rzp_test_'),
  };
}

/** Settings that only make sense together. */
function crossCheck(c: Config, isProd: boolean) {
  if (c.media.storage === 's3' && !c.media.s3.bucket) errors.push('MEDIA_STORAGE=s3 needs MEDIA_S3_BUCKET');
  if (c.defaultChannel === 'whatsapp' && !(c.whatsapp.phoneNumberId && c.whatsapp.accessToken))
    errors.push('DEFAULT_CHANNEL=whatsapp needs WA_PHONE_NUMBER_ID and WA_ACCESS_TOKEN');
  if (!!c.whatsapp.phoneNumberId !== !!c.whatsapp.accessToken)
    warnings.push('WhatsApp needs both WA_PHONE_NUMBER_ID and WA_ACCESS_TOKEN; only one is set, so WhatsApp is off');
  if (c.whatsapp.phoneNumberId && !c.whatsapp.appSecret && isProd)
    warnings.push('WA_APP_SECRET is not set: WhatsApp webhook calls are refused, so no messages come in');
  if (!c.auth.secret) warnings.push('AUTH_SECRET is not set: a random one is used, so everyone is logged out on restart');
  if (!c.auth.adminPassword) warnings.push('ADMIN_PASSWORD is not set: the admin console cannot be signed in to');
  if (isProd && !c.publicUrl) warnings.push('PUBLIC_URL is not set: links sent on WhatsApp use the last address a request came from');
  const rp = c.razorpay;
  if (!!rp.keyId !== !!rp.keySecret) warnings.push('Razorpay needs both RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET; only one is set, so billing is off');
  if (rp.enabled && !rp.webhookSecret) warnings.push('RAZORPAY_WEBHOOK_SECRET is not set: Razorpay webhooks are refused, so payments are not recorded');
  if (rp.enabled && !isProd && !rp.testMode) warnings.push('RAZORPAY_KEY_ID is a live key outside production');
}

export type Config = ReturnType<typeof build>;
export const config: Config = build();

/** .env names OCTO does not read: likely typos. Each with the closest real name. */
function unknownKeys(): string[] {
  return ENV_FILE_KEYS.filter((k) => !known.has(k)).map((k) => {
    const near = closest(k, [...known]);
    return near ? `${k} is not an OCTO setting (did you mean ${near}?)` : `${k} is not an OCTO setting`;
  });
}

function closest(name: string, options: string[]): string | null {
  let best: string | null = null;
  let bestScore = Infinity;
  for (const o of options) {
    const score = o.startsWith(name) || name.startsWith(o) ? Math.abs(o.length - name.length) / 2 : distance(name, o);
    if (score < bestScore) [best, bestScore] = [o, score];
  }
  return bestScore <= Math.max(3, name.length / 3) ? best : null;
}

function distance(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return d[b.length];
}

/** Problems found in the settings: errors stop the server, warnings are logged. */
export function configProblems() {
  return { file: ENV_FILE, errors: [...errors], warnings: [...warnings, ...unknownKeys()] };
}

/** One line for the startup log; no secrets. */
export function configSummary(): string {
  const ai =
    [config.llm.apiKey ? `gateway ${config.llm.model}` : null, config.gemini.apiKey ? `gemini ${config.gemini.model}` : null].filter(Boolean).join(' + ') ||
    'offline reader only';
  const media = config.media.storage === 's3' ? `s3://${config.media.s3.bucket}/${config.media.s3.prefix}` : `disk ${config.media.dir}`;
  const wa = config.whatsapp.phoneNumberId && config.whatsapp.accessToken ? 'on' : 'off';
  return `${config.env} · port ${config.port} · AI ${ai} · media ${media} · WhatsApp ${wa} · scheduler ${config.schedulerEnabled ? 'on' : 'off'} · billing ${config.razorpay.enabled ? (config.razorpay.testMode ? 'on (test)' : 'on') : 'off'} · company guard ${config.tenantGuard.mode}`;
}

// `node apps/api/dist/config.js`: check the settings without starting OCTO (deploy/update.sh runs it
// before the restart, so a bad .env never takes the running server down).
if (require.main === module) {
  const p = configProblems();
  for (const w of p.warnings) console.log(`warning: ${w}`);
  for (const e of p.errors) console.log(`error:   ${e}`);
  console.log(p.errors.length ? `\nSettings in ${p.file} need fixing; OCTO would not start.` : `Settings OK: ${configSummary()}`);
  process.exit(p.errors.length ? 1 : 0);
}
