import { Injectable, Logger } from '@nestjs/common';
import { Interpretation } from '../common/types';
import { mentionsName } from '../common/util';
import { config } from '../config';
import { AiContext, AiEngine, AiInput, LlmTrace } from './ai.types';
import { LlmAuditService } from './llm-audit.service';
import { GeminiEngine } from './gemini.engine';
import { HeuristicEngine } from './heuristic.engine';
import { OpenAICompatEngine } from './openai-compat.engine';
import { AiService } from './ai.service';

/**
 * Which model reads which message:
 *  - voice notes and photos → Gemini (GEMINI_API_KEY), which hears and sees;
 *  - text → the OpenAI-compatible gateway (LLM_*), else Gemini.
 * If a model is not configured or a call fails, the next one is tried, ending with the
 * offline rule-based reader, so the bot never goes silent.
 */
@Injectable()
export class AiServiceImpl implements AiService {
  private readonly log = new Logger(AiService.name);
  private readonly heuristic = new HeuristicEngine();
  private readonly llm: OpenAICompatEngine | null;
  private readonly gemini: GeminiEngine | null;

  constructor(private readonly audit: LlmAuditService) {
    const { llm, gemini } = config;
    this.llm = llm.apiKey
      ? new OpenAICompatEngine({ baseUrl: llm.baseUrl, apiKey: llm.apiKey, model: llm.model, vision: llm.vision, timeoutMs: llm.timeoutMs })
      : null;
    this.gemini = gemini.apiKey
      ? new GeminiEngine({ apiKey: gemini.apiKey, model: gemini.model, timeoutMs: gemini.timeoutMs, baseUrl: gemini.baseUrl ?? undefined })
      : null;
    this.log.log(`AI engine: ${this.engineName}`);
  }

  get engineName(): string {
    const names = [this.llm?.name, this.gemini?.name].filter(Boolean);
    return names.length ? names.join(' + ') : 'heuristic';
  }

  /** Whether photos are read by a model; otherwise they need a caption. */
  get readsImages(): boolean {
    return !!this.gemini || (!!this.llm && config.llm.vision);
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
    // The model sees the active site and the recent chat; a site counts as named only if this
    // message says it. Otherwise the site resolver uses the active site and offers "Switch Site".
    const said = input.audio ? r.transcript : t;
    if (r.siteName && said && !input.images?.length && !mentionsName(said, r.siteName)) {
      this.log.log(`${r.engine ?? 'engine'} named site "${r.siteName}" that "${said.slice(0, 60)}" does not mention; dropped`);
      r = { ...r, siteName: null };
    }
    // "arrey ye upi tag nhi tha" is a remark, not a request to see pending payments.
    if (r.intent === 'PENDING_TAGS' && t && !input.audio && !asksForPending(t)) {
      this.log.warn(`${r.engine ?? 'engine'} read "${t}" as PENDING_TAGS; not a pending request`);
      return { ...r, intent: 'UNKNOWN', reply: r.reply || 'Maaf kijiye, galat samjha. Aap kya poochna chahte the? Dobara likh dein.' };
    }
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

/** A real ask for pending UPI tags: a short command, or words that ask to see / tag them, with no "nahi". */
export function asksForPending(text: string): boolean {
  const t = text.toLowerCase().replace(/\s+/g, ' ').trim();
  if (/\b(nahi|nhi|nahin|nai|not|galat|mat)\b/.test(t)) return false;
  if (/^(pending|untagged|tag|pending tag|pending upi|upi pending)[\s.!?]*$/.test(t)) return true;
  return /\b(pending|untagged|baaki|baki|bache|bacha)\b/.test(t) || /\btag\s*(kar|karo|karna|karne|krna|krne|dikhao|batao)\b/.test(t);
}
