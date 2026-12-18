import type { AiCallDetail, AiCallPage, AiUsageSummary } from '@octo/shared';
import { Wire } from '../common/wire';

export interface UsageQuery {
  days?: string;
  companyId?: string;
}

export interface CallsQuery extends UsageQuery {
  page?: string;
  model?: string;
  status?: string;
  kind?: string;
}

/** Admin portal "AI usage": what the language models cost, on what, and for whom. Implemented by LlmUsageServiceImpl. */
export abstract class LlmUsageService {
  /** Totals, breakdowns and the most expensive calls. */
  abstract summary(q: UsageQuery): Promise<Wire<AiUsageSummary>>;
  /** One page of calls, newest first, without the big fields. */
  abstract list(q: CallsQuery): Promise<Wire<AiCallPage>>;
  /** Everything about one call, with the system prompt it used. */
  abstract detail(id: string): Promise<Wire<AiCallDetail>>;
}
