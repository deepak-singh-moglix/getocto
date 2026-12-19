import { Interpretation } from '../common/types';
import { AiContext, AiInput } from './ai.types';

/**
 * Which model reads which message:
 *  - voice notes and photos → Gemini (GEMINI_API_KEY), which hears and sees;
 *  - text → the OpenAI-compatible gateway (LLM_*), else Gemini.
 * If a model is not configured or a call fails, the next one is tried, ending with the
 * offline rule-based reader, so the bot never goes silent.
 */
export abstract class AiService {
  abstract get engineName(): string;
  /** Whether photos are read by a model; otherwise they need a caption. */
  abstract get readsImages(): boolean;
  /** Whether WhatsApp voice notes are understood (the web simulator also sends a browser transcript). */
  abstract get hearsVoice(): boolean;
  abstract interpret(input: AiInput, ctx: AiContext): Promise<Interpretation>;
}
