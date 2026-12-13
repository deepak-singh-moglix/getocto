import { Injectable, Logger } from '@nestjs/common';
import { Interpretation } from '../common/types';
import { AiContext, AiEngine, AiInput, LlmTrace } from './ai.types';
import { LlmAuditService } from './llm-audit.service';
import { GeminiEngine } from './gemini.engine';
import { HeuristicEngine } from './heuristic.engine';
import { OpenAICompatEngine } from './openai-compat.engine';

const DEFAULT_BASE_URL = 'https://os.vanikedge.ai/gateway/v1';
const DEFAULT_MODEL = 'qwen3.8-27b-fp8';
const DEFAULT_GEMINI = 'gemini-2.5-flash';

/**
 * Which model reads which message:
 *  - voice notes and photos → Gemini (GEMINI_API_KEY), which hears and sees;
 *  - text → the OpenAI-compatible gateway (LLM_*), else Gemini.
 * If a model is not configured or a call fails, the next one is tried, ending with the
 * offline rule-based reader, so the bot never goes silent.
 */
@Injectable()
export class AiService {
  private readonly log = new Logger(AiService.name);
  private readonly heuristic = new HeuristicEngine();
  private readonly llm: OpenAICompatEngine | null;
  private readonly gemini: GeminiEngine | null;

  constructor(private readonly audit: LlmAuditService) {
    const apiKey = process.env.LLM_API_KEY?.trim();
    this.llm = apiKey
      ? new OpenAICompatEngine({
          baseUrl: process.env.LLM_BASE_URL?.trim() || DEFAULT_BASE_URL,
          apiKey,
          model: process.env.LLM_MODEL?.trim() || DEFAULT_MODEL,
          vision: process.env.LLM_VISION === 'true',
          timeoutMs: Number(process.env.LLM_TIMEOUT_MS || 30000),
        })
      : null;
    const gKey = process.env.GEMINI_API_KEY?.trim();
    this.gemini = gKey
      ? new GeminiEngine({
          apiKey: gKey,
          model: process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI,
          timeoutMs: Number(process.env.LLM_TIMEOUT_MS || 45000),
          baseUrl: process.env.GEMINI_BASE_URL?.trim() || undefined,
        })
      : null;
    this.log.log(`AI engine: ${this.engineName}`);
  }

  get engineName(): string {
    const names = [this.llm?.name, this.gemini?.name].filter(Boolean);
    return names.length ? names.join(' + ') : 'heuristic';
  }

  /** Whether photos are read by a model; otherwise they need a caption. */
  get readsImages(): boolean {
    return !!this.gemini || (!!this.llm && process.env.LLM_VISION === 'true');
  }

  /** Whether WhatsApp voice notes are understood (the web simulator also sends a browser transcript). */
  get hearsVoice(): boolean {
    return !!this.gemini;
  }

  async interpret(input: AiInput, ctx: AiContext): Promise<Interpretation> {
    const media = !!input.audio || !!input.images?.length;
    const order: AiEngine[] = [];
    if (media && this.gemini) order.push(this.gemini);
    if (this.llm) order.push(this.llm);
    if (this.gemini && !order.includes(this.gemini)) order.push(this.gemini);
    for (const [i, engine] of order.entries()) {
      const trace: LlmTrace = {};
      const started = Date.now();
      try {
        const r = await engine.interpret(input, ctx, trace);
        this.audit.record(trace, { engine: engine.name, attempt: i + 1, status: 'ok', latencyMs: Date.now() - started, input, ctx, parsed: r });
        return await this.guard(input, ctx, r);
      } catch (e) {
        this.audit.record(trace, { engine: engine.name, attempt: i + 1, status: 'error', error: e.message, latencyMs: Date.now() - started, input, ctx });
        this.log.error(`${engine.name} failed${order.at(-1) === engine ? ', using heuristic' : ', trying next'}: ${e.message}`);
      }
    }
    return this.heuristic.interpret(input, ctx);
  }

  /**
   * "Rakesh se ab tak kitna maal le chuke?" asks for a material total. A model sometimes reads it
   * as a new delivery (which would send the dealer a bogus confirm) or as a payment question.
   * When the text is plainly a quantity question with no number in it and the rules see a
   * material-total query, the rules win: logging a delivery from a question is the costly mistake.
   */
  private async guard(input: AiInput, ctx: AiContext, r: Interpretation): Promise<Interpretation> {
    const t = input.text?.trim() ?? '';
    if (!t || input.audio || input.images?.length || r.intent === 'MATERIAL_TOTAL') return r;
    if (!OVERRIDABLE.has(r.intent) || /\d/.test(t) || !QUESTION_RE.test(t)) return r;
    const h = await this.heuristic.interpret(input, ctx);
    if (h.intent !== 'MATERIAL_TOTAL') return r;
    this.log.warn(`${r.engine ?? 'engine'} read "${t}" as ${r.intent}; using MATERIAL_TOTAL`);
    return { ...h, engine: `${r.engine ?? 'llm'}+rules` };
  }
}

const OVERRIDABLE = new Set<string>(['MATERIAL_RECEIPT', 'PAYEE_TOTAL', 'EXPENSE', 'UNKNOWN', 'HELP']);
const QUESTION_RE = /\b(kitna|kitni|kitne|kitta|kya kya|kaun kaun|how much|how many)\b|\?\s*$/i;
