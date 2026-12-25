import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { TraceService } from '../core/trace.service';
import { Intent, Interpretation } from '../common/types';
import { Awaiting, AwaitingType } from '../schemas';
import { Turn } from './turn';

/**
 * How a feature plugs into the chat. Each flow declares what it handles:
 *   - intents:  what the AI understood ("EXPENSE", "INDENT"…)
 *   - buttons:  button / list replies, by the part of the id before the first ":"
 *               (`indent_ok:<id>` → "indent_ok", called with the remaining parts)
 *   - replies:  answers to a question the bot asked (ConversationState.awaiting.type)
 * The router only looks things up here, so a new feature is one new flow file plus one
 * line in FLOW_HANDLER_CLASSES (app.module.ts). Two flows claiming the same key is a
 * startup error, not a silent override.
 */
export interface FlowHandler {
  routes(): FlowRoutes;
  /**
   * Optional check before any intent runs (billing: read-only once a subscription lapses).
   * Returns false when it answered the turn itself and the intent must not run.
   */
  gate?(turn: Turn, intent: Intent): Promise<boolean>;
}

export interface FlowRoutes {
  intents?: Partial<Record<Intent, IntentRoute>>;
  buttons?: Record<string, ButtonRoute>;
  replies?: Partial<Record<AwaitingType, ReplyRoute>>;
}

/** `siteId` is set when a parked intent is replayed after the user picked a site. */
export type IntentRoute = (turn: Turn, interp: Interpretation, siteId?: string) => Promise<unknown>;
/** `args` are the id parts after the action ("upi_site:<payment>:<cat>:<site>" → [payment, cat, site]). */
export type ButtonRoute = (turn: Turn, args: string[], id: string) => Promise<unknown>;
/** Returns false when the message is not an answer, so it is read as a new message. */
export type ReplyRoute = (turn: Turn, awaiting: Awaiting, ctx: ReplyContext) => Promise<boolean>;

export interface ReplyContext {
  /** Trimmed text of the message ('' for media without a caption). */
  text: string;
  /** "skip", "chhodo", "cancel"… */
  isSkip: boolean;
  /** Reads the message with the AI, telling it what answer is expected. */
  interpret(hint: string): Promise<Interpretation>;
}

export const FLOW_HANDLERS = Symbol('FLOW_HANDLERS');

@Injectable()
export class FlowRegistry {
  private readonly log = new Logger(FlowRegistry.name);
  private readonly intents = new Map<string, { owner: string; run: IntentRoute }>();
  private readonly buttons = new Map<string, { owner: string; run: ButtonRoute }>();
  private readonly replies = new Map<string, { owner: string; run: ReplyRoute }>();
  private readonly gates: NonNullable<FlowHandler['gate']>[] = [];

  constructor(
    @Inject(FLOW_HANDLERS) handlers: FlowHandler[],
    @Optional() private readonly trace?: TraceService,
  ) {
    for (const h of handlers) this.add(h.constructor.name.replace(/Impl$/, ''), h.routes());
    for (const h of handlers) if (typeof h.gate === 'function') this.gates.push(h.gate.bind(h));
  }

  /** Registers routes; throws if another owner already handles one of the keys. */
  add(owner: string, routes: FlowRoutes) {
    put(this.intents, 'intent', owner, routes.intents);
    put(this.buttons, 'button', owner, routes.buttons);
    put(this.replies, 'reply', owner, routes.replies);
    this.log.debug(
      `${owner}: ${Object.keys(routes.intents ?? {}).length} intents, ${Object.keys(routes.buttons ?? {}).length} buttons, ${Object.keys(routes.replies ?? {}).length} replies`,
    );
  }

  intent(intent: Intent): IntentRoute | undefined {
    const r = this.intents.get(intent);
    this.trace?.step(r ? `Flow ${r.owner}` : 'No flow for this intent', `intent ${intent}`, { ok: !!r });
    if (!r || !this.gates.length) return r?.run;
    return async (turn, interp, siteId) => {
      for (const gate of this.gates) {
        if (await gate(turn, intent)) continue;
        this.trace?.step('Stopped by a gate', `intent ${intent}`, { ok: false });
        return;
      }
      return r.run(turn, interp, siteId);
    };
  }

  button(action: string): ButtonRoute | undefined {
    const r = this.buttons.get(action);
    this.trace?.step(r ? `Button → ${r.owner}` : 'Unknown button', action, { ok: !!r });
    return r?.run;
  }

  /** The handler of a pending question; the trace notes when the message turns out not to be its answer. */
  reply(type: string): ReplyRoute | undefined {
    const r = this.replies.get(type);
    if (!r) return undefined;
    this.trace?.step(`Pending question → ${r.owner}`, `awaiting ${type}`);
    return async (turn, awaiting, ctx) => {
      const answered = await r.run(turn, awaiting, ctx);
      if (!answered) this.trace?.step('Not an answer to it', 'read as a new message');
      return answered;
    };
  }

  /** Who handles what, for tests and debugging. */
  table() {
    const list = (m: Map<string, { owner: string }>) => Object.fromEntries([...m].map(([k, v]) => [k, v.owner]));
    return { intents: list(this.intents), buttons: list(this.buttons), replies: list(this.replies) };
  }
}

function put<T>(map: Map<string, { owner: string; run: T }>, what: string, owner: string, entries?: Partial<Record<string, T>>) {
  for (const [key, run] of Object.entries(entries ?? {})) {
    if (!run) continue;
    const prev = map.get(key);
    if (prev) throw new Error(`${what} "${key}" is handled by both ${prev.owner} and ${owner}`);
    map.set(key, { owner, run: run as T });
  }
}
