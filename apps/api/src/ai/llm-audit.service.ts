import { Interpretation } from '../common/types';
import { AiContext, AiInput, LlmTrace } from './ai.types';

export interface CallOutcome {
  engine: string;
  attempt: number;
  /** fixed: the answer was repaired (a field renamed or filled in by the rules). */
  status: 'ok' | 'error' | 'fixed';
  error?: string | null;
  latencyMs: number;
  input: AiInput;
  ctx: AiContext;
  parsed?: Interpretation | null;
}

/**
 * Saves every language-model call in `llm_calls` (tokens, cost, who it was for, prompt and
 * answer) so the spend on AI can be audited. Saving never delays or breaks a reply.
 */
export abstract class LlmAuditService {
  /** Fire and forget: errors are logged, never thrown. */
  abstract record(trace: LlmTrace, outcome: CallOutcome): void;
  /** Resolves once saved; used by record() and by tests. */
  abstract save(trace: LlmTrace, o: CallOutcome): Promise<void>;
  /** Daily 03:30 IST: drop raw bodies older than RAW_DAYS (tokens and cost stay). */
  abstract trimRaw(): Promise<void>;
}
