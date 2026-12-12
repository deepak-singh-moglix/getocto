import { Injectable, Logger } from '@nestjs/common';
import { Interpretation } from '../common/types';
import { AiContext, AiInput } from './ai.types';
import { HeuristicEngine } from './heuristic.engine';
import { OpenAICompatEngine } from './openai-compat.engine';

const DEFAULT_BASE_URL = 'https://os.vanikedge.ai/gateway/v1';
const DEFAULT_MODEL = 'qwen3.8-27b-fp8';

/**
 * OCTO understands messages through the OpenAI-compatible LLM gateway (LLM_*).
 * If the gateway is not configured or a call fails, the offline rule-based reader
 * handles the message so the bot never goes silent.
 */
@Injectable()
export class AiService {
  private readonly log = new Logger(AiService.name);
  private readonly heuristic = new HeuristicEngine();
  private readonly llm: OpenAICompatEngine | null;

  constructor() {
    const apiKey = process.env.LLM_API_KEY?.trim();
    this.llm = apiKey
      ? new OpenAICompatEngine({
          baseUrl: process.env.LLM_BASE_URL?.trim() || DEFAULT_BASE_URL,
          apiKey,
          model: process.env.LLM_MODEL?.trim() || DEFAULT_MODEL,
          vision: process.env.LLM_VISION === 'true',
          timeoutMs: Number(process.env.LLM_TIMEOUT_MS || 30000),
        })
      : null;
    this.log.log(`AI engine: ${this.llm ? this.llm.name : 'heuristic (set LLM_API_KEY to use the LLM gateway)'}`);
  }

  get engineName(): string {
    return this.llm?.name ?? 'heuristic';
  }

  /** Whether photos are read by the model (LLM_VISION=true), otherwise they need a caption. */
  get readsImages(): boolean {
    return !!this.llm && process.env.LLM_VISION === 'true';
  }

  async interpret(input: AiInput, ctx: AiContext): Promise<Interpretation> {
    if (this.llm) {
      try {
        return await this.llm.interpret(input, ctx);
      } catch (e) {
        this.log.error(`${this.llm.name} failed, using heuristic: ${e.message}`);
      }
    }
    return this.heuristic.interpret(input, ctx);
  }
}
