import { Schema } from 'mongoose';
import { Id, ObjectId } from './common';

/* What happened to each inbound message, step by step (platform data, read by the OCTO admin). */

/** One step: `at` is ms since the webhook arrived, `ms` how long the step itself took. */
export interface TraceStep {
  at: number;
  name: string;
  detail?: string | null;
  ms?: number | null;
  ok: boolean;
}

/** One inbound message from arrival to the last reply (collection `message_traces`). */
export interface MessageTrace {
  id: string;
  messageLogId?: Id | null;
  /** Conversation key: the phone, or `g:<groupId>` in a group. */
  conv: string;
  phone: string;
  channel: string;
  kind: string;
  text?: string | null;
  who: { companyId?: Id | null; userId?: Id | null; role?: string | null; name?: string | null };
  /** When the user sent it (provider timestamp) and when it reached us. */
  sentAt?: Date | null;
  receivedAt: Date;
  totalMs: number;
  status: 'ok' | 'error' | 'skipped';
  error?: string | null;
  replies: number;
  steps: TraceStep[];
  /** The request id its log lines carry (logger.ts). */
  requestId?: string | null;
  createdAt: Date;
}

/** Traces are for debugging: kept this many days. */
export const TRACE_DAYS = 30;

export const MessageTraceSchema = new Schema<MessageTrace>(
  {
    messageLogId: { type: ObjectId, default: null },
    conv: { type: String, required: true },
    phone: { type: String, required: true },
    channel: { type: String, required: true },
    kind: { type: String, required: true },
    text: { type: String, default: null },
    who: {
      companyId: { type: ObjectId, default: null },
      userId: { type: ObjectId, default: null },
      role: { type: String, default: null },
      name: { type: String, default: null },
    },
    sentAt: { type: Date, default: null },
    receivedAt: { type: Date, required: true },
    totalMs: { type: Number, default: 0 },
    status: { type: String, enum: ['ok', 'error', 'skipped'], default: 'ok' },
    error: { type: String, default: null },
    replies: { type: Number, default: 0 },
    steps: { type: Schema.Types.Mixed, default: [] },
    requestId: { type: String, default: null, index: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'message_traces', minimize: false },
);
MessageTraceSchema.index({ createdAt: 1 }, { expireAfterSeconds: TRACE_DAYS * 24 * 3600 });
MessageTraceSchema.index({ messageLogId: 1 });
MessageTraceSchema.index({ conv: 1, createdAt: -1 });
