import { Interpretation } from '../common/types';
import { LlmUsage } from '../schemas';

export interface AiContext {
  role: 'OWNER' | 'SUPERVISOR' | 'TRADE' | 'DEALER' | 'UNKNOWN';
  userName?: string;
  sites: string[];
  /** Company sites the sender is not on (destination of a transfer). */
  otherSites?: string[];
  activeSite?: string | null;
  engineers: string[];
  dealers: string[];
  /** What the bot is currently waiting for from this user, if anything. */
  awaiting?: string | null;
  /** The last few messages of this chat, oldest first ("User: …", "OCTO: …"), for references like "ye", "abhi bheja". */
  recent?: string[];
  today: string;
  /** The language OCTO replies in for this sender; any text the model writes for them (reply) uses it. */
  replyLanguage?: 'en' | 'hinglish';
  /** Not sent to the model: who the call is for, saved in llm_calls for the spend audit. */
  audit?: AiAudit;
}

export interface AiInput {
  text?: string | null;
  /** Web simulator only: browser speech-to-text, used when no cloud model is configured. */
  transcriptHint?: string | null;
  audio?: { buffer: Buffer; mimeType: string } | null;
  images?: { buffer: Buffer; mimeType: string }[];
}

type IdLike = string | null | undefined;

export interface AiAudit {
  companyId?: IdLike;
  siteId?: IdLike;
  userId?: IdLike;
  phone?: string | null;
  channel?: string | null;
  messageLogId?: IdLike;
  /** Stored media the model was given (voice note or photo). */
  mediaId?: IdLike;
  /** What the call was for: message, awaiting, dealer_note, trade_message. */
  purpose?: string;
  /** Extra instruction, e.g. "UPI payment details: amount, payee name, UTR". */
  hint?: string | null;
}

/** Filled in by an engine as it calls the model, so the call can be audited (llm_calls). */
export interface LlmTrace {
  provider?: string;
  model?: string;
  /** Full system prompt; stored once in llm_prompts, calls keep its version. */
  system?: string;
  userPrompt?: string;
  params?: any;
  /** Request body with media and the system prompt left out. */
  request?: any;
  response?: any;
  outputText?: string;
  finishReason?: string | null;
  httpStatus?: number;
  usage?: LlmUsage | null;
  /** Answer fields renamed to the schema's spelling ("impres → imprest"). */
  fixes?: string[];
}

export interface AiEngine {
  readonly name: string;
  interpret(input: AiInput, ctx: AiContext, trace?: LlmTrace): Promise<Interpretation>;
  /** A task with its own prompt (signup, …): the model's JSON answer as text. */
  ask?(system: string, user: string, trace?: LlmTrace): Promise<string>;
}

/** A small reading task with its own prompt, answered as one JSON object. */
export interface JsonTask {
  /** Saved as the call's purpose in llm_calls ("signup"). */
  purpose: string;
  system: string;
  user: string;
}

/** "<base64: 48213 bytes>" in place of media, so logs stay small. */
export function omitted(b64: string) {
  return `<base64 omitted: ${Math.floor((b64.length * 3) / 4)} bytes>`;
}

export const SYSTEM_PLACEHOLDER = '<system prompt: see llm_prompts by promptVersion>';

/** Gemini usageMetadata → OCTO usage. */
export function geminiUsage(u: any): LlmUsage | null {
  if (!u) return null;
  const by = { text: 0, audio: 0, image: 0 };
  for (const d of u.promptTokensDetails ?? []) {
    const m = String(d.modality ?? '').toUpperCase();
    const n = Number(d.tokenCount) || 0;
    if (m === 'AUDIO') by.audio += n;
    else if (m === 'IMAGE' || m === 'VIDEO' || m === 'DOCUMENT') by.image += n;
    else by.text += n;
  }
  const input = Number(u.promptTokenCount) || 0;
  if (!by.text && !by.audio && !by.image) by.text = input;
  const output = Number(u.candidatesTokenCount) || 0;
  const thinking = Number(u.thoughtsTokenCount) || 0;
  return {
    inputTokens: input,
    inputByType: by,
    cachedTokens: Number(u.cachedContentTokenCount) || 0,
    outputTokens: output,
    thinkingTokens: thinking,
    totalTokens: Number(u.totalTokenCount) || input + output + thinking,
  };
}

/** OpenAI-style usage → OCTO usage. Reasoning tokens are part of completion_tokens there. */
export function openAiUsage(u: any): LlmUsage | null {
  if (!u) return null;
  const input = Number(u.prompt_tokens) || 0;
  const completion = Number(u.completion_tokens) || 0;
  const thinking = Number(u.completion_tokens_details?.reasoning_tokens) || 0;
  return {
    inputTokens: input,
    inputByType: { text: input, audio: 0, image: 0 },
    cachedTokens: Number(u.prompt_tokens_details?.cached_tokens) || 0,
    outputTokens: Math.max(0, completion - thinking),
    thinkingTokens: thinking,
    totalTokens: Number(u.total_tokens) || input + completion,
  };
}
