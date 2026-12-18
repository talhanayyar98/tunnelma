import type { Config } from '../../config';
import { FakeProvider } from './fake';
import { GeminiProvider } from './gemini';
import { OpenAiCompatibleProvider } from './openai-compatible';
import type { LlmProviders } from './provider';

/** The providers this server's environment sets up. Keys stay inside the providers. */
export function llmProviders(config: Config): LlmProviders {
  const providers: LlmProviders = {};
  if (config.GEMINI_API_KEY) {
    providers.gemini = new GeminiProvider({
      apiKey: config.GEMINI_API_KEY,
      defaultModel: config.GEMINI_MODEL,
      thinkingLevel: config.GEMINI_THINKING_LEVEL,
    });
  }
  if (config.OPENAI_COMPAT_BASE_URL && config.OPENAI_COMPAT_MODEL) {
    providers.openai_compatible = new OpenAiCompatibleProvider({
      baseUrl: config.OPENAI_COMPAT_BASE_URL,
      apiKey: config.OPENAI_COMPAT_API_KEY,
      defaultModel: config.OPENAI_COMPAT_MODEL,
    });
  }
  if (config.LLM_FAKE) providers.fake = new FakeProvider();
  return providers;
}
