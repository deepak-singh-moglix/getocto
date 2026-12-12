import { Interpretation } from '../common/types';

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
  today: string;
}

export interface AiInput {
  text?: string | null;
  /** Web simulator only: browser speech-to-text, used when no cloud model is configured. */
  transcriptHint?: string | null;
  audio?: { buffer: Buffer; mimeType: string } | null;
  images?: { buffer: Buffer; mimeType: string }[];
}

export interface AiEngine {
  readonly name: string;
  interpret(input: AiInput, ctx: AiContext): Promise<Interpretation>;
}
