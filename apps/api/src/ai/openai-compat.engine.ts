import { Logger } from '@nestjs/common';
import { EXPENSE_CATEGORIES, Interpretation } from '../common/types';
import { AiContext, AiEngine, AiInput } from './ai.types';
import { INTENTS, SCHEMA, SYSTEM } from './prompt';
import { HeuristicEngine, paidToOf, preNormalize } from './heuristic.engine';

export interface OpenAICompatConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  /** Send photos as image_url parts (only for vision models). */
  vision: boolean;
  timeoutMs: number;
}

/**
 * Any OpenAI-compatible /chat/completions endpoint (LiteLLM, vLLM, OpenRouter…), e.g. the
 * Qwen gateway. Asks for JSON matching OCTO's schema. If the server rejects `json_schema`,
 * it retries once with `json_object`.
 *
 * Voice notes: these endpoints take text, so the transcript comes from the browser
 * (web simulator). Without one, the heuristic's NO_TRANSCRIPT reply is used.
 */
export class OpenAICompatEngine implements AiEngine {
  readonly name: string;
  private readonly log = new Logger('OpenAICompatEngine');
  private schemaMode: 'json_schema' | 'json_object' = 'json_schema';

  constructor(private readonly cfg: OpenAICompatConfig) {
    this.name = `llm:${cfg.model}`;
  }

  async interpret(input: AiInput, ctx: AiContext): Promise<Interpretation> {
    const spoken = input.audio ? (input.transcriptHint ?? '').trim() : '';
    const hasImage = !!input.images?.length;
    if (input.audio && !spoken && !input.text) return new HeuristicEngine().interpret(input, ctx);

    const contextText = contextOf(ctx);
    const parts: string[] = [contextText];
    if (spoken) parts.push(`Voice note transcript (Hinglish, may have speech-to-text errors): ${spoken}`);
    if (input.text) parts.push(`${hasImage ? 'Image caption' : 'Message'}: ${input.text}`);
    if (hasImage && !this.cfg.vision) parts.push('An image was attached but cannot be seen. Use the caption only; if there is no caption, set intent UNKNOWN and ocrConfidence 0.');
    if (hasImage && this.cfg.vision && !input.text) parts.push('Image attached, no caption.');
    parts.push('Respond with ONE JSON object only, matching the schema.');

    const userContent: any =
      hasImage && this.cfg.vision
        ? [
            { type: 'text', text: parts.join('\n') },
            ...input.images!.map((img) => ({ type: 'image_url', image_url: { url: `data:${img.mimeType};base64,${img.buffer.toString('base64')}` } })),
          ]
        : parts.join('\n');

    const raw = await this.complete([
      { role: 'system', content: `${SYSTEM}\n\nJSON schema of your answer:\n${JSON.stringify(SCHEMA)}` },
      { role: 'user', content: userContent },
    ]);
    const parsed = normalizeInterpretation(extractJson(raw), this.name);
    if (spoken && !parsed.transcript) parsed.transcript = spoken;
    if (hasImage && !this.cfg.vision && !input.text) parsed.ocrConfidence = 0;
    // The model sometimes leaves the payee only in the item ("Shyam ko 1512 diye" → item "Shyam").
    const said = input.text || spoken;
    if (parsed.intent === 'EXPENSE' && parsed.expense && !parsed.expense.paidTo && said) parsed.expense.paidTo = paidToOf(preNormalize(said));
    return parsed;
  }

  private async complete(messages: any[]): Promise<string> {
    const body = (mode: 'json_schema' | 'json_object') => ({
      model: this.cfg.model,
      messages,
      temperature: 0.1,
      max_tokens: 1200,
      chat_template_kwargs: { enable_thinking: false },
      response_format: mode === 'json_schema' ? { type: 'json_schema', json_schema: { name: 'octo_interpretation', schema: SCHEMA } } : { type: 'json_object' },
    });
    let res = await this.post(body(this.schemaMode));
    if (res.status === 400 && this.schemaMode === 'json_schema') {
      this.log.warn('json_schema rejected by gateway; using json_object from now on');
      this.schemaMode = 'json_object';
      res = await this.post(body('json_object'));
    }
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`LLM ${res.status}: ${json?.error?.message?.slice(0, 200) ?? 'request failed'}`);
    return json?.choices?.[0]?.message?.content ?? '';
  }

  private post(body: any) {
    return fetch(`${this.cfg.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.cfg.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.cfg.timeoutMs),
    });
  }
}

/** Tolerates ```json fences and leftover <think> blocks. */
export function extractJson(text: string): any {
  const cleaned = text.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/```(?:json)?/g, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error(`LLM returned no JSON: ${cleaned.slice(0, 120)}`);
  return JSON.parse(cleaned.slice(start, end + 1));
}

export function normalizeInterpretation(p: any, engine: string): Interpretation {
  const out = (p ?? {}) as Interpretation;
  if (!INTENTS.includes(out.intent)) out.intent = 'UNKNOWN';
  out.confidence = typeof out.confidence === 'number' ? out.confidence : 0.7;
  out.engine = engine;
  if (out.expense?.items) {
    out.expense.items = out.expense.items
      .filter((i) => Number(i.amount) > 0)
      .map((i) => ({ ...i, amount: Number(i.amount), category: (EXPENSE_CATEGORIES as readonly string[]).includes(i.category) ? i.category : 'OTHER' }));
    out.expense.total = out.expense.items.reduce((a, b) => a + b.amount, 0);
    if (!out.expense.items.length) out.expense = null;
  }
  if (out.upi && !(Number(out.upi.amount) > 0)) out.upi = null;
  if (out.imprest && !(Number(out.imprest.amount) > 0)) out.imprest = null;
  return out;
}

/** The facts about the sender the model needs (sites, people, what we're waiting for). */
export function contextOf(ctx: AiContext): string {
  return (
      `Context:\n- Today (IST): ${ctx.today}\n- Sender role: ${ctx.role}${ctx.userName ? ` (${ctx.userName})` : ''}\n` +
      `- Known sites: ${ctx.sites.join(', ') || 'none'}\n${ctx.otherSites?.length ? `- Other company sites (only as a transfer destination): ${ctx.otherSites.join(', ')}\n` : ''}- Active site: ${ctx.activeSite ?? 'none'}\n` +
      `- Engineers/supervisors: ${ctx.engineers.join(', ') || 'none'}\n- Known dealers: ${ctx.dealers.join(', ') || 'none'}\n` +
      (ctx.awaiting ? `- Bot is currently waiting for: ${ctx.awaiting}\n` : '')
  );
}
