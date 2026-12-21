import type { MessageTraceDto } from '@octo/shared';
import { Types } from 'mongoose';
import { Wire } from '../common/wire';

/** What is known about an inbound message when it arrives. */
export interface TraceStart {
  conv?: string;
  phone: string;
  channel: string;
  kind: string;
  text?: string | null;
  /** When the user sent it (provider timestamp). */
  sentAt?: Date | null;
  /** When the webhook reached us; defaults to now. */
  receivedAt?: Date;
}

/** Filled in once the router knows who is speaking and has logged the message. */
export interface TracePatch {
  conv?: string;
  messageLogId?: Types.ObjectId | null;
  who?: { companyId?: Types.ObjectId | null; userId?: Types.ObjectId | null; role?: string | null; name?: string | null };
}

export interface StepOptions {
  /** How long the step took. */
  ms?: number;
  /** False for a failed step (an engine error, a send that did not go out). */
  ok?: boolean;
  /** The step sent a message (counts towards `replies`). */
  reply?: boolean;
  /** Who the message went to; named in the step when it is not the sender. */
  to?: string;
}

/**
 * Records what happens to each inbound message, step by step, from the webhook to the last
 * reply: who sent it, which path it took, every AI attempt, the flow that ran, each message
 * sent. The trace follows the work through async calls (AsyncLocalStorage), so code deep in
 * the chain just calls `step()`; outside a trace (scheduler, startup) `step()` does nothing.
 * Recording never delays or breaks a reply.
 */
export abstract class TraceService {
  /** Runs `fn` inside a new trace; work `fn` starts or queues stays in it. */
  abstract begin<T>(start: TraceStart, fn: () => Promise<T>): Promise<T>;
  abstract step(name: string, detail?: string | null, opts?: StepOptions): void;
  /** Times `fn` as one step; `detail` describes its result. A throw is recorded and rethrown. */
  abstract timed<T>(name: string, fn: () => Promise<T>, detail?: (r: T) => string | null): Promise<T>;
  abstract set(patch: TracePatch): void;
  /** Marks the trace as failed with this error. */
  abstract fail(error: unknown): void;
  /** Saves the current trace. Later calls, and steps after it, do nothing. */
  abstract end(status?: 'ok' | 'skipped'): Promise<void>;
  /** The trace of one inbound message log, for the admin console. */
  abstract ofMessage(messageLogId: string): Promise<Wire<MessageTraceDto> | null>;
  /** Newest traces, of one conversation when `conv` is given. */
  abstract latest(q: { conv?: string; limit?: number }): Promise<Wire<MessageTraceDto>[]>;
}
