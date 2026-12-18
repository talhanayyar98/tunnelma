/**
 * Any model served with an OpenAI-style chat API (/v1/chat/completions): a local model (Ollama,
 * vLLM, LM Studio) or a hosted one, such as an EU-hosted service, so that code can stay on
 * servers the university chooses.
 */
import type { LlmProvider, LlmReply, LlmRequest } from './provider';
import { asNumber, asString, at, LlmError, postJson } from './provider';

export interface OpenAiCompatibleOptions {
  /** Up to and including the version, such as http://127.0.0.1:11434/v1. */
  baseUrl: string;
  apiKey?: string | undefined;
  defaultModel: string;
}

export class OpenAiCompatibleProvider implements LlmProvider {
  readonly id = 'openai_compatible' as const;
  readonly defaultModel: string;
  readonly #options: OpenAiCompatibleOptions;

  constructor(options: OpenAiCompatibleOptions) {
    this.#options = options;
    this.defaultModel = options.defaultModel;
  }

  async generate(request: LlmRequest): Promise<LlmReply> {
    const url = `${this.#options.baseUrl.replace(/\/+$/, '')}/chat/completions`;
    const json = await postJson(
      'The model server',
      url,
      this.#options.apiKey ? { authorization: `Bearer ${this.#options.apiKey}` } : {},
      {
        model: request.model,
        messages: [
          { role: 'system', content: request.system },
          { role: 'user', content: request.prompt },
        ],
        temperature: request.temperature,
        max_tokens: request.maxOutputTokens,
        stream: false,
      },
      request.signal,
    );
    const text = asString(at(json, 'choices', 0, 'message', 'content')) ?? '';
    if (!text.trim()) {
      const reason = asString(at(json, 'choices', 0, 'finish_reason')) ?? 'no text';
      throw new LlmError(`The model server sent no hint (${reason})`, reason === 'no text');
    }
    return {
      text,
      modelVersion: asString(at(json, 'model')),
      inputTokens: asNumber(at(json, 'usage', 'prompt_tokens')),
      outputTokens: asNumber(at(json, 'usage', 'completion_tokens')),
    };
  }
}
