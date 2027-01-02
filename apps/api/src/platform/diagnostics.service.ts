import type { BugReport, ErrorReport } from '@octo/shared';

/**
 * Admin tools for finding bugs without a shell on the server: the warning and error log grouped
 * into problems, and one chat message written out as a plain-text bug report. Read-only.
 * Implemented by DiagnosticsServiceImpl.
 */
export abstract class DiagnosticsService {
  /** Warnings and errors of the last `days` IST days (1–14), one group per problem, latest first. */
  abstract errors(days: number): Promise<ErrorReport>;
  /** One inbound message: who, what the AI read, the trace, the replies, the chat before and its log lines. */
  abstract bugReport(messageLogId: string): Promise<BugReport>;
}
