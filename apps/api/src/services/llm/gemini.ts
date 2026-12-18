/**
 * Google's Gemini API (generateContent), called with fetch. The key goes in a header, never in
 * the URL, so it cannot end up in a log of requests.
 */
import type { LlmProvider, LlmReply, LlmRequest } from './provider';
import { asNumber, asString, at, LlmError, postJson } from './provider';

export const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com';

export interface GeminiOptions {
  apiKey: string;
  defaultModel: string;
  /** Sent as thinkingConfig.thinkingLevel when set; otherwise the model's default applies. */
  thinkingLevel?: string | undefined;
  /** For tests: a stand-in server. */
  baseUrl?: string;
}

export class GeminiProvider implements LlmProvider {
  readonly id = 'gemini' as const;
  readonly defaultModel: string;
  readonly #options: GeminiOptions;

  constructor(options: GeminiOptions) {
    this.#options = options;
    this.defaultModel = options.defaultModel;
  }

  async generate(request: LlmRequest): Promise<LlmReply> {
    const base = this.#options.baseUrl ?? GEMINI_BASE_URL;
    const url = `${base}/v1beta/models/${encodeURIComponent(request.model)}:generateContent`;
    const body = {
      systemInstruction: { parts: [{ text: request.system }] },
      contents: [{ role: 'user', parts: [{ text: request.prompt }] }],
      generationConfig: {
        temperature: request.temperature,
        maxOutputTokens: request.maxOutputTokens,
        ...(this.#options.thinkingLevel && {
          thinkingConfig: { thinkingLevel: this.#options.thinkingLevel },
        }),
      },
    };
    const json = await postJson(
      'Gemini',
      url,
      { 'x-goog-api-key': this.#options.apiKey },
      body,
      request.signal,
    );
    const parts = at(json, 'candidates', 0, 'content', 'parts');
    const text = Array.isArray(parts)
      ? parts
          // Thought summaries, if a model sends them, are not part of the hint.
          .filter((p) => at(p, 'thought') !== true)
          .map((p) => asString(at(p, 'text')) ?? '')
          .join('')
      : '';
    if (!text.trim()) {
      const reason = asString(at(json, 'candidates', 0, 'finishReason')) ?? 'no text';
      throw new LlmError(`Gemini sent no hint (${reason})`, reason === 'no text');
    }
    return {
      text,
      modelVersion: asString(at(json, 'modelVersion')),
      inputTokens: asNumber(at(json, 'usageMetadata', 'promptTokenCount')),
      outputTokens: asNumber(at(json, 'usageMetadata', 'candidatesTokenCount')),
    };
  }
}
