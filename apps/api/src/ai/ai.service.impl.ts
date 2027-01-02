import { Injectable, Logger } from '@nestjs/common';
import { Intent, Interpretation } from '../common/types';
import { mentionsName } from '../common/util';
import { config } from '../config';
import { AiContext, AiEngine, AiInput, JsonTask, LlmTrace } from './ai.types';
import { LlmAuditService } from './llm-audit.service';
import { GeminiEngine } from './gemini.engine';
import { GREETING_RE, HeuristicEngine, isLanguageCommand } from './heuristic.engine';
import { stockReportAsk } from './heuristic.stock';
import { extractJson, OpenAICompatEngine } from './openai-compat.engine';
import { AiService } from './ai.service';
import { TraceService } from '../core/trace.service';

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

  constructor(
    private readonly audit: LlmAuditService,
    private readonly traces: TraceService,
  ) {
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
    // A model reads "menu" against the chat before it (a Dashboard tap → DASHBOARD): the rules don't.
    if (!media && !ctx.awaiting && (GREETING_RE.test(input.text ?? '') || isLanguageCommand(input.text ?? ''))) {
      const h = await this.heuristic.interpret(input, ctx);
      this.traces.step('Rules: menu / greeting', `intent ${h.intent}`);
      return h;
    }
    const order: AiEngine[] = [];
    if (media && this.gemini) order.push(this.gemini);
    if (this.llm) order.push(this.llm);
    if (this.gemini && !order.includes(this.gemini)) order.push(this.gemini);
    let askedAgain = false;
    for (let i = 0; i < order.length; i++) {
      const engine = order[i];
      const trace: LlmTrace = {};
      const started = Date.now();
      try {
        const raw = await engine.interpret(input, ctx, trace);
        const { r, fix, again } = await this.check(raw, input, ctx, trace, askedAgain);
        const outcome = { engine: engine.name, attempt: i + 1, latencyMs: Date.now() - started, input, ctx, parsed: r };
        if (again) {
          // Asked once more: the next engine, or this one again when it is the last.
          askedAgain = true;
          if (i === order.length - 1) order.push(engine);
          this.audit.record(trace, { ...outcome, status: 'error', error: again });
          this.traces.step(`AI ${engine.name} answer incomplete`, again, { ms: Date.now() - started, ok: false });
          this.log.warn(`${engine.name}: ${again}`);
          continue;
        }
        this.audit.record(trace, { ...outcome, status: fix ? 'fixed' : 'ok', error: fix });
        this.traces.step(`AI ${engine.name}`, aiDetail(r, trace, ctx), { ms: Date.now() - started });
        if (fix) this.traces.step('AI answer fixed', fix);
        const g = await this.guard(input, ctx, tidyItems(r));
        if (g.intent !== r.intent || g.siteName !== r.siteName) this.traces.step('AI answer corrected by rules', `${r.intent} → ${g.intent}`);
        return g;
      } catch (e) {
        this.audit.record(trace, { engine: engine.name, attempt: i + 1, status: 'error', error: e.message, latencyMs: Date.now() - started, input, ctx });
        this.traces.step(`AI ${engine.name} failed`, e.message, { ms: Date.now() - started, ok: false });
        this.log.error(`${engine.name} failed${i === order.length - 1 ? ', using heuristic' : ', trying next'}: ${e.message}`);
      }
    }
    const h = tidyItems(await this.heuristic.interpret(input, ctx));
    this.traces.step('Rules (no AI)', aiDetail(h, {}, ctx));
    return h;
  }

  async readJson(task: JsonTask, ctx: AiContext): Promise<Record<string, unknown> | null> {
    const engines = [this.llm, this.gemini].filter((e): e is OpenAICompatEngine | GeminiEngine => !!e);
    const audited = { ...ctx, audit: { ...ctx.audit, purpose: task.purpose } };
    for (const [i, engine] of engines.entries()) {
      const trace: LlmTrace = {};
      const started = Date.now();
      const outcome = { engine: engine.name, attempt: i + 1, input: { text: task.user }, ctx: audited };
      try {
        const out = extractJson(await engine.ask(task.system, task.user, trace));
        if (!out || typeof out !== 'object' || Array.isArray(out)) throw new Error('answer is not a JSON object');
        this.audit.record(trace, { ...outcome, status: 'ok', latencyMs: Date.now() - started });
        this.traces.step(`AI ${engine.name}: ${task.purpose}`, JSON.stringify(out).slice(0, 160), { ms: Date.now() - started });
        return out;
      } catch (e) {
        this.audit.record(trace, { ...outcome, status: 'error', error: e.message, latencyMs: Date.now() - started });
        this.traces.step(`AI ${engine.name} failed: ${task.purpose}`, e.message, { ms: Date.now() - started, ok: false });
        this.log.error(`${engine.name} ${task.purpose} failed${i === engines.length - 1 ? ', using rules' : ', trying next'}: ${e.message}`);
      }
    }
    return null;
  }

  /**
   * An answer whose intent lacks the data it needs ("IMPREST_CREDIT" with no imprest) would
   * make OCTO ask for what the user already said. The rules fill it in when they read the same
   * intent; otherwise the model is asked once more. A second incomplete answer is used as it
   * is, and the flow asks the user.
   */
  private async check(r: Interpretation, input: AiInput, ctx: AiContext, trace: LlmTrace, askedAgain: boolean) {
    const renamed = trace.fixes?.length ? `Renamed ${trace.fixes.join(', ')}` : null;
    const field = missingPayload(r);
    if (!field) return { r, fix: renamed, again: null };
    const h = await this.heuristic.interpret(input, ctx);
    if (h.intent === r.intent && h[field]) {
      return { r: { ...r, [field]: h[field], engine: `${r.engine ?? 'llm'}+rules` }, fix: `${r.intent} had no ${field}; filled in by the rules`, again: null };
    }
    if (askedAgain) return { r, fix: renamed, again: null };
    return { r, fix: null, again: `${r.intent} had no ${field}; asked again` };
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
    // The model's own words may say something was done ("sara kharcha zero kar diya", "aage se
    // message nahi karenge"). Only a flow acts, so such a reply would be false: say what OCTO can do.
    if ((r.intent === 'UNKNOWN' || r.intent === 'HELP') && r.reply && claimsAction(r.reply)) {
      this.log.warn(`${r.engine ?? 'engine'} reply claimed an action: "${r.reply.slice(0, 80)}"; replaced`);
      r = { ...r, reply: ctx.replyLanguage === 'en' ? CANT_DO.en : CANT_DO.hinglish };
    }
    // "arrey ye upi tag nhi tha" is a remark, not a request to see pending payments.
    if (r.intent === 'PENDING_TAGS' && t && !input.audio && !asksForPending(t)) {
      this.log.warn(`${r.engine ?? 'engine'} read "${t}" as PENDING_TAGS; not a pending request`);
      const sorry =
        ctx.replyLanguage === 'en'
          ? 'Sorry, I misunderstood. What did you want to ask? Please type it again.'
          : 'Maaf kijiye, galat samjha. Aap kya poochna chahte the? Dobara likh dein.';
      return { ...r, intent: 'UNKNOWN', reply: r.reply || sorry };
    }
    // "Diesel issue report" asks for litres; a model reads it as rupees spent on fuel.
    const asked = said ?? '';
    const litres = r.intent === 'EXPENSE_TOTAL' && asked && !input.images?.length ? stockReportAsk(asked) : null;
    if (litres) {
      this.log.warn(`${r.engine ?? 'engine'} read "${asked.slice(0, 60)}" as EXPENSE_TOTAL; it asks for ${litres.query?.material} used`);
      return { ...r, ...litres, engine: `${r.engine ?? 'llm'}+rules` } as Interpretation;
    }
    if (!t || input.audio || input.images?.length || r.intent === 'MATERIAL_TOTAL') return r;
    // The model only chatted ("stock register ki photo bhejiye") where the rules read a plain ask to see something.
    if (r.intent === 'UNKNOWN' || r.intent === 'HELP') {
      const h = await this.heuristic.interpret(input, ctx);
      if (READ_ONLY_ASKS.has(h.intent)) {
        this.log.warn(`${r.engine ?? 'engine'} only replied to "${t.slice(0, 60)}"; the rules read ${h.intent}`);
        return { ...h, engine: `${r.engine ?? 'llm'}+rules` };
      }
    }
    if (!OVERRIDABLE.has(r.intent) || /\d/.test(t) || !QUESTION_RE.test(t)) return r;
    const h = await this.heuristic.interpret(input, ctx);
    if (h.intent !== 'MATERIAL_TOTAL') return r;
    this.log.warn(`${r.engine ?? 'engine'} read "${t}" as ${r.intent}; using MATERIAL_TOTAL`);
    return { ...h, engine: `${r.engine ?? 'llm'}+rules` };
  }
}

/** Said instead of a model reply that claims an action no flow took. */
export const CANT_DO = {
  hinglish:
    'Maaf kijiye, ye main khud nahi kar sakta. Galat entry ho to *undo* likhein (last entry hat jayegi), ya amount theek karne ke liye likhein: "3000 nahi 3500 tha". Baaki ke liye apne owner ko batayein.',
  en: 'Sorry, I can\'t do that myself. To remove a wrong entry, type *undo* (it removes the last one), or to fix an amount type: "3000 not 3500". For anything else, please tell your owner.',
};

/**
 * Whether a model's free reply says something was done or promised ("zero kar diya", "hata di",
 * "message nahi karenge", "I've deleted"). Asking or offering ("kar sakte hain") is fine.
 */
export function claimsAction(reply: string): boolean {
  const t = reply.toLowerCase();
  return (
    /\b(kar|kr)\s*(diya|diye|di|dia|denge|dunga|dungi|dega|degi)\b/.test(t) ||
    /\b(hata|mita|badal|cancel|delete|band|update|save)\s*(kar\s*)?(diya|diye|di|dia|denge|dunga|diya hai|di hai)\b/.test(t) ||
    /\bnahi\s+(karenge|karunga|bhejenge|bhejunga|aayega|aayenge|aayegi)\b/.test(t) ||
    /\b(zero|delete|deleted|removed|cleared|cancelled|canceled|stopped|reset)\b/.test(t) ||
    /\b(i|we)\s*('ve|'ll| have| will)\s+(deleted|removed|cleared|stopped|updated|changed|fixed|stop|delete|remove|clear)\b/.test(t) ||
    /\bwon'?t\s+(message|send|text)\b/.test(t)
  );
}

/** The field each intent's flow reads its data from. */
const NEEDS: Partial<Record<Intent, keyof Interpretation>> = {
  IMPREST_CREDIT: 'imprest',
  EXPENSE: 'expense',
  UPI_PAYMENT: 'upi',
  MATERIAL_RECEIPT: 'material',
  TRANSFER: 'material',
  PROGRESS_UPDATE: 'progress',
  CORRECTION: 'correction',
  ADD_WORKER: 'worker',
  BUDGET_SET: 'budget',
  RENTAL_START: 'rental',
  STOCK_REGISTER: 'register',
};

/** The field an intent needs and the answer lacks, or null. */
export function missingPayload(r: Interpretation): keyof Interpretation | null {
  const field = NEEDS[r.intent];
  return field && !r[field] ? field : null;
}

// STOCK_USED: "cement kitna laga?" asks for a total; it does not report usage.
/** Asks that only show something (nothing is saved): safe for the rules to answer when a model just chatted. */
const READ_ONLY_ASKS = new Set<string>(['STOCK', 'REPORT', 'BALANCE', 'LIST_SITES', 'DASHBOARD', 'TALK_TO_TEAM']);
const OVERRIDABLE = new Set<string>(['MATERIAL_RECEIPT', 'PAYEE_TOTAL', 'EXPENSE', 'UNKNOWN', 'HELP', 'STOCK_USED']);

const QUESTION_RE = /\b(kitna|kitni|kitne|kitta|kya kya|kaun kaun|how much|how many)\b|\?\s*$/i;

/** A real ask for pending UPI tags: a short command, or words that ask to see / tag them, with no "nahi". */
export function asksForPending(text: string): boolean {
  const t = text.toLowerCase().replace(/\s+/g, ' ').trim();
  if (/\b(nahi|nhi|nahin|nai|not|galat|mat)\b/.test(t)) return false;
  if (/^(pending|untagged|tag|pending tag|pending upi|upi pending)[\s.!?]*$/.test(t)) return true;
  return /\b(pending|untagged|baaki|baki|bache|bacha)\b/.test(t) || /\btag\s*(kar|karo|karna|karne|krna|krne|dikhao|batao)\b/.test(t);
}

/** One line for the trace: what the engine understood, and what it cost in tokens. */
export function aiDetail(r: Interpretation, t: LlmTrace, ctx: AiContext): string {
  const bits = [`intent ${r.intent}`, r.confidence != null ? `conf ${r.confidence}` : null, r.imageKind ? `photo ${r.imageKind}` : null];
  if (r.siteName) bits.push(`site ${r.siteName}`);
  if (r.transcript) bits.push(`heard "${r.transcript.slice(0, 60)}"`);
  if (t.model) bits.push(t.model);
  if (t.usage) bits.push(`${t.usage.totalTokens} tokens`);
  if (ctx.awaiting) bits.push(`expecting: ${ctx.awaiting.slice(0, 40)}`);
  return bits.filter(Boolean).join(' · ');
}

/** Material names start with a capital whichever engine read them ("cement" → "Cement", "TMT sariya" stays). */
export function tidyItems(r: Interpretation): Interpretation {
  const items = r.material?.items;
  if (!items?.length) return r;
  const cap = (m: string) => (m ? m.trim().charAt(0).toUpperCase() + m.trim().slice(1) : m);
  return { ...r, material: { ...r.material!, items: items.map((i) => ({ ...i, material: cap(i.material) })) } };
}
