import { Interpretation } from '../common/types';
import { AiContext, AiEngine, AiInput, LlmTrace, SYSTEM_PLACEHOLDER, geminiUsage, omitted } from './ai.types';
import { paidToOf, preNormalize } from './heuristic.parse';
import { contextOf, extractJson, normalizeInterpretation } from './openai-compat.engine';
import { SCHEMA, SYSTEM } from './prompt';

export interface GeminiConfig {
  apiKey: string;
  model: string;
  timeoutMs: number;
  baseUrl?: string;
  /** Waits before each retry when Gemini is busy (429 / 5xx). */
  retryDelaysMs?: number[];
}

/** Gemini answers 503 "high demand" in bursts that pass in a second or two: try again before giving up. */
const RETRY_DELAYS_MS = [800, 2000];
const BUSY = new Set([429, 500, 502, 503, 504]);

/**
 * Google Gemini (native generateContent API). Hears WhatsApp voice notes (audio/ogg) and
 * reads photos (parchi, UPI screenshots, challans, labour photos) directly, so it is used
 * whenever a message carries media. Same JSON contract as the text LLM engine.
 */
export class GeminiEngine implements AiEngine {
  readonly name: string;

  constructor(private readonly cfg: GeminiConfig) {
    this.name = `gemini:${cfg.model}`;
  }

  async interpret(input: AiInput, ctx: AiContext, trace: LlmTrace = {}): Promise<Interpretation> {
    const parts: any[] = [];
    const lines: string[] = [contextOf(ctx)];
    if (input.audio)
      lines.push('A voice note is attached (Hinglish or English). Put what was said, word for word, in "transcript", then read it like a typed message.');
    if (input.transcriptHint) lines.push(`Browser speech-to-text of the voice note (may have errors): ${input.transcriptHint}`);
    if (input.images?.length)
      lines.push(
        `${input.images.length} image(s) attached. Read them carefully (handwritten parchi, UPI screenshot, challan, stock register page, labour or site photo) and set imageKind.`,
      );
    if (input.text) lines.push(`${input.images?.length ? 'Caption' : 'Message'}: ${input.text}`);
    lines.push('Respond with ONE JSON object only, matching the schema.');
    parts.push({ text: lines.join('\n') });
    if (input.audio) parts.push({ inline_data: { mime_type: audioMime(input.audio.mimeType), data: input.audio.buffer.toString('base64') } });
    for (const img of input.images ?? []) parts.push({ inline_data: { mime_type: img.mimeType, data: img.buffer.toString('base64') } });

    const system = `${SYSTEM}\n\nJSON schema of your answer:\n${JSON.stringify(SCHEMA)}`;
    const generationConfig = { temperature: 0.1, responseMimeType: 'application/json', maxOutputTokens: 2048 };
    const body = { systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts }], generationConfig };
    Object.assign(trace, {
      provider: 'gemini',
      model: this.cfg.model,
      system,
      userPrompt: lines.join('\n'),
      params: generationConfig,
      request: {
        ...body,
        systemInstruction: { parts: [{ text: SYSTEM_PLACEHOLDER }] },
        contents: [
          {
            role: 'user',
            parts: parts.map((p) => (p.inline_data ? { inline_data: { mime_type: p.inline_data.mime_type, data: omitted(p.inline_data.data) } } : p)),
          },
        ],
      },
    });
    const text = await this.generate(body, trace);
    const parsed = normalizeInterpretation(extractJson(text), this.name, trace);
    if (input.audio && !parsed.transcript && input.transcriptHint) parsed.transcript = input.transcriptHint;
    const said = input.text || parsed.transcript;
    if (parsed.intent === 'EXPENSE' && parsed.expense && !parsed.expense.paidTo && said) parsed.expense.paidTo = paidToOf(preNormalize(said));
    return parsed;
  }

  async ask(system: string, user: string, trace: LlmTrace = {}): Promise<string> {
    const generationConfig = { temperature: 0.1, responseMimeType: 'application/json', maxOutputTokens: 1024 };
    const body = { systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: user }] }], generationConfig };
    Object.assign(trace, {
      provider: 'gemini',
      model: this.cfg.model,
      system,
      userPrompt: user,
      params: generationConfig,
      request: { ...body, systemInstruction: { parts: [{ text: SYSTEM_PLACEHOLDER }] } },
    });
    return this.generate(body, trace);
  }

  /** generateContent, tried again after a short wait while Gemini says it is busy. */
  private async generate(body: any, trace: LlmTrace): Promise<string> {
    const delays = this.cfg.retryDelaysMs ?? RETRY_DELAYS_MS;
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.call(body, trace);
      } catch (e) {
        if (!BUSY.has((e as GeminiError).status) || attempt >= delays.length) throw e;
        await new Promise((r) => setTimeout(r, delays[attempt]));
      }
    }
  }

  /** One generateContent call: the answer's text, with usage and the raw response on the trace. */
  private async call(body: any, trace: LlmTrace): Promise<string> {
    const base = (this.cfg.baseUrl ?? 'https://generativelanguage.googleapis.com/v1beta').replace(/\/$/, '');
    const res = await fetch(`${base}/models/${encodeURIComponent(this.cfg.model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.cfg.apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.cfg.timeoutMs),
    });
    const json: any = await res.json().catch(() => ({}));
    trace.httpStatus = res.status;
    trace.response = json;
    trace.usage = geminiUsage(json?.usageMetadata);
    if (!res.ok) throw new GeminiError(res.status, `Gemini ${res.status}: ${json?.error?.message?.slice(0, 200) ?? 'request failed'}`);
    const text = (json?.candidates?.[0]?.content?.parts ?? [])
      .filter((p: any) => !p.thought)
      .map((p: any) => p.text ?? '')
      .join('');
    trace.outputText = text;
    trace.finishReason = json?.candidates?.[0]?.finishReason ?? null;
    return text;
  }
}

/** A failed call, with the HTTP status so a busy answer can be retried. */
class GeminiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** WhatsApp voice notes are "audio/ogg; codecs=opus"; Gemini wants the bare type. */
function audioMime(m: string) {
  const t = m.split(';')[0].trim().toLowerCase();
  if (t === 'audio/opus') return 'audio/ogg';
  if (t === 'audio/webm' || t === 'video/webm') return 'audio/webm';
  return t || 'audio/ogg';
}
