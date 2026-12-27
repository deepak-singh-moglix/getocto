import { Schema } from 'mongoose';
import { Id, ObjectId } from './common';

/* Every AI call with its prompt, answer, tokens and cost (platform data, not company-scoped). */

/** Who a model call was made for. Every field is optional: some calls have no company yet. */
export interface LlmCallWho {
  companyId?: Id | null;
  siteId?: Id | null;
  userId?: Id | null;
  role?: string | null;
  phone?: string | null;
  channel?: string | null;
  messageLogId?: Id | null;
}

export interface LlmUsage {
  inputTokens: number;
  inputByType: { text: number; audio: number; image: number };
  cachedTokens: number;
  /** Answer tokens, not counting thinking. */
  outputTokens: number;
  thinkingTokens: number;
  totalTokens: number;
}

export interface LlmCost {
  currency: 'USD';
  input: number;
  output: number;
  total: number;
  totalInr: number;
  /** False when no price is configured for this model (cost shows 0). */
  priced: boolean;
  /** Prices used, per million tokens, so old records stay right after prices change. */
  rates: { inputPerM: number; audioInputPerM: number; cachedPerM: number; outputPerM: number; usdInr: number };
}

/** One call to a language model (collection `llm_calls`): for auditing spend. */
export interface LlmCall {
  id: string;
  provider: string;
  model: string;
  engine: string;
  purpose: string;
  /** voice, image or text: what the model had to read. */
  inputKind: 'voice' | 'image' | 'text';
  hint?: string | null;
  attempt: number;
  status: 'ok' | 'error' | 'fixed';
  error?: string | null;
  httpStatus?: number | null;
  latencyMs: number;
  who: LlmCallWho;
  input: {
    promptVersion: string;
    userPrompt: string;
    text?: string | null;
    media: { kind: string; mediaId?: Id | null; mimeType: string; bytes: number }[];
    params: any;
  };
  output: { text?: string | null; parsed?: any; finishReason?: string | null };
  usage?: LlmUsage | null;
  cost?: LlmCost | null;
  /** Exact request (media and system prompt left out) and response. Cleared after 180 days. */
  raw?: { request: any; response: any } | null;
  createdAt: Date;
}
export const LlmCallSchema = new Schema<LlmCall>(
  {
    provider: { type: String, required: true },
    model: { type: String, required: true },
    engine: { type: String, required: true },
    purpose: { type: String, default: 'interpret' },
    inputKind: { type: String, enum: ['voice', 'image', 'text'], required: true },
    hint: { type: String, default: null },
    attempt: { type: Number, default: 1 },
    status: { type: String, enum: ['ok', 'error', 'fixed'], required: true },
    error: { type: String, default: null },
    httpStatus: { type: Number, default: null },
    latencyMs: { type: Number, default: 0 },
    who: {
      companyId: { type: ObjectId, default: null },
      siteId: { type: ObjectId, default: null },
      userId: { type: ObjectId, default: null },
      role: { type: String, default: null },
      phone: { type: String, default: null },
      channel: { type: String, default: null },
      messageLogId: { type: ObjectId, default: null },
    },
    input: { type: Schema.Types.Mixed, default: null },
    output: { type: Schema.Types.Mixed, default: null },
    usage: { type: Schema.Types.Mixed, default: null },
    cost: { type: Schema.Types.Mixed, default: null },
    raw: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'llm_calls', minimize: false },
);
LlmCallSchema.index({ createdAt: -1 });
LlmCallSchema.index({ 'who.companyId': 1, createdAt: -1 });
LlmCallSchema.index({ model: 1, createdAt: -1 });
LlmCallSchema.index({ 'cost.total': -1 });

/** Each distinct system prompt, stored once (collection `llm_prompts`); calls point at it by version. */
export interface LlmPrompt {
  id: string;
  version: string;
  text: string;
  chars: number;
  firstUsedAt: Date;
}
export const LlmPromptSchema = new Schema<LlmPrompt>(
  {
    version: { type: String, required: true, unique: true },
    text: { type: String, required: true },
    chars: { type: Number, default: 0 },
    firstUsedAt: { type: Date, default: () => new Date() },
  },
  { collection: 'llm_prompts' },
);
