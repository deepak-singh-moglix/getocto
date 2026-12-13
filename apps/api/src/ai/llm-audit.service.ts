import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Cron } from '@nestjs/schedule';
import { createHash } from 'crypto';
import { Model, Types } from 'mongoose';
import { Interpretation } from '../common/types';
import { LlmCall, LlmCost, LlmPrompt, LlmUsage } from '../schemas';
import { AiContext, AiInput, LlmTrace } from './ai.types';

export interface CallOutcome {
  engine: string;
  attempt: number;
  status: 'ok' | 'error';
  error?: string | null;
  latencyMs: number;
  input: AiInput;
  ctx: AiContext;
  parsed?: Interpretation | null;
}

type Rates = LlmCost['rates'] & { priced: boolean };

/** Raw request/response bodies are kept this long; tokens and cost are kept for good. */
const RAW_DAYS = 180;

/**
 * Saves every language-model call in `llm_calls` (tokens, cost, who it was for, prompt and
 * answer) so the spend on AI can be audited. Saving never delays or breaks a reply.
 */
@Injectable()
export class LlmAuditService {
  private readonly log = new Logger(LlmAuditService.name);
  private readonly knownPrompts = new Set<string>();

  constructor(
    @InjectModel('LlmCall') private readonly calls: Model<LlmCall>,
    @InjectModel('LlmPrompt') private readonly prompts: Model<LlmPrompt>,
  ) {}

  /** Fire and forget: errors are logged, never thrown. */
  record(trace: LlmTrace, outcome: CallOutcome): void {
    if (!trace.request || !trace.provider) return; // the engine answered without calling a model
    this.save(trace, outcome).catch((e) => this.log.error(`llm_calls save failed: ${e.message}`));
  }

  /** Resolves once saved; used by record() and by tests. */
  async save(trace: LlmTrace, o: CallOutcome) {
    const system = trace.system ?? '';
    const promptVersion = createHash('sha1').update(system).digest('hex').slice(0, 10);
    if (system && !this.knownPrompts.has(promptVersion)) {
      await this.prompts.updateOne(
        { version: promptVersion },
        { $setOnInsert: { version: promptVersion, text: system, chars: system.length, firstUsedAt: new Date() } },
        { upsert: true },
      );
      this.knownPrompts.add(promptVersion);
    }
    const a = o.ctx.audit ?? {};
    const media = [
      ...(o.input.audio ? [{ kind: 'audio', mediaId: oid(a.mediaId), mimeType: o.input.audio.mimeType, bytes: o.input.audio.buffer.length }] : []),
      ...(o.input.images ?? []).map((img) => ({ kind: 'image', mediaId: oid(a.mediaId), mimeType: img.mimeType, bytes: img.buffer.length })),
    ];
    const usage = trace.usage ?? null;
    await this.calls.create({
      provider: trace.provider,
      model: trace.model ?? 'unknown',
      engine: o.engine,
      purpose: a.purpose ?? 'message',
      inputKind: o.input.audio ? 'voice' : o.input.images?.length ? 'image' : 'text',
      hint: a.hint ?? null,
      attempt: o.attempt,
      status: o.status,
      error: o.error ? o.error.slice(0, 500) : null,
      httpStatus: trace.httpStatus ?? null,
      latencyMs: o.latencyMs,
      who: {
        companyId: oid(a.companyId),
        siteId: oid(a.siteId),
        userId: oid(a.userId),
        role: o.ctx.role ?? null,
        phone: a.phone ?? null,
        channel: a.channel ?? null,
        messageLogId: oid(a.messageLogId),
      },
      input: { promptVersion, userPrompt: trace.userPrompt ?? '', text: o.input.text ?? null, media, params: trace.params ?? null },
      output: { text: trace.outputText ?? null, parsed: o.parsed ?? null, finishReason: trace.finishReason ?? null },
      usage,
      cost: usage ? costOf(usage, ratesFor(trace.provider!)) : null,
      raw: { request: trace.request, response: trace.response ?? null },
    });
  }

  /** Daily 03:30 IST: drop raw bodies older than RAW_DAYS (tokens and cost stay). */
  @Cron('30 3 * * *', { timeZone: 'Asia/Kolkata' })
  async trimRaw() {
    if (process.env.SCHEDULER_ENABLED === 'false') return;
    const before = new Date(Date.now() - RAW_DAYS * 864e5);
    const r = await this.calls.updateMany({ createdAt: { $lt: before }, raw: { $ne: null } }, { $set: { raw: null } });
    if (r.modifiedCount) this.log.log(`llm_calls: cleared raw bodies of ${r.modifiedCount} calls older than ${RAW_DAYS} days`);
  }
}

function oid(v: unknown): Types.ObjectId | null {
  if (!v) return null;
  if (v instanceof Types.ObjectId) return v;
  const s = String(v);
  return Types.ObjectId.isValid(s) && s.length === 24 ? new Types.ObjectId(s) : null;
}

const num = (name: string, fallback: number) => {
  const v = process.env[name]?.trim();
  return v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : fallback;
};

/**
 * USD per million tokens, from .env. Gemini defaults are the published gemini-2.5-flash rates
 * (check Google's price page). The gateway has no public price: 0 until LLM_PRICE_GATEWAY_* is set.
 */
export function ratesFor(provider: string): Rates {
  const usdInr = num('USD_INR', 85);
  if (provider === 'gemini') {
    const inputPerM = num('LLM_PRICE_GEMINI_INPUT_PER_M', 0.3);
    return {
      inputPerM,
      audioInputPerM: num('LLM_PRICE_GEMINI_AUDIO_PER_M', 1.0),
      cachedPerM: num('LLM_PRICE_GEMINI_CACHED_PER_M', 0.03),
      outputPerM: num('LLM_PRICE_GEMINI_OUTPUT_PER_M', 2.5),
      usdInr,
      priced: true,
    };
  }
  const inputPerM = num('LLM_PRICE_GATEWAY_INPUT_PER_M', 0);
  const outputPerM = num('LLM_PRICE_GATEWAY_OUTPUT_PER_M', 0);
  return { inputPerM, audioInputPerM: inputPerM, cachedPerM: num('LLM_PRICE_GATEWAY_CACHED_PER_M', inputPerM), outputPerM, usdInr, priced: inputPerM > 0 || outputPerM > 0 };
}

/** Thinking is billed as output. Cached input (the system prompt) is billed at the cached rate. */
export function costOf(u: LlmUsage, r: Rates): LlmCost {
  const textLike = u.inputByType.text + u.inputByType.image;
  const cached = Math.min(u.cachedTokens, textLike);
  const input = ((textLike - cached) * r.inputPerM + cached * r.cachedPerM + u.inputByType.audio * r.audioInputPerM) / 1e6;
  const output = ((u.outputTokens + u.thinkingTokens) * r.outputPerM) / 1e6;
  const total = input + output;
  const { priced, ...rates } = r;
  return { currency: 'USD', input: round(input, 6), output: round(output, 6), total: round(total, 6), totalInr: round(total * r.usdInr, 4), priced, rates };
}

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;
