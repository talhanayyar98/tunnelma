/**
 * Generated hints: the study's settings for the language model that writes hints in `llm`
 * conditions (BUILD_SPEC §6.4). The model is called only by the API; the browser never sees a
 * provider, a key or a prompt.
 */
import { z } from 'zod';

export const LlmProviderId = z
  .enum(['gemini', 'openai_compatible', 'fake'])
  .describe(
    'gemini: Google’s Gemini API. openai_compatible: a local or hosted model with an OpenAI-style chat API. fake: canned replies, for tests only.',
  );
export type LlmProviderId = z.infer<typeof LlmProviderId>;

/** Versions of the hint prompt, oldest first. A version is added, never edited. */
export const PROMPT_VERSIONS = ['hint-v1'] as const;
export const PromptVersion = z
  .enum(PROMPT_VERSIONS)
  .describe('Version of the system prompt, kept in the repository.');
export type PromptVersion = z.infer<typeof PromptVersion>;

export const HintLanguage = z
  .enum(['en', 'fi'])
  .describe('Language of generated hints: en (English) or fi (Finnish).');
export type HintLanguage = z.infer<typeof HintLanguage>;

/** A model id as the provider names it, such as gemini-3.5-flash-lite. */
export const LlmModel = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[\w.:/-]+$/, 'Letters, digits and . _ : / - only.');

export const LlmSettings = z.object({
  provider: LlmProviderId,
  model: LlmModel.describe('Model id, pinned for the whole study.'),
  promptVersion: PromptVersion,
  temperature: z.number().min(0).max(1).describe('Sampling temperature; low keeps hints alike.'),
  language: HintLanguage,
  timeoutSec: z
    .number()
    .int()
    .min(2)
    .max(60)
    .describe(
      'Seconds the model has to write a usable hint, retry included; after that a scripted hint is given.',
    ),
  tokenBudget: z
    .number()
    .int()
    .min(1_000)
    .nullable()
    .describe(
      'Tokens (in and out) the study may use; after that, hints are scripted. Empty: no limit.',
    ),
  paused: z
    .boolean()
    .describe('True while researchers have paused generated hints; scripted hints are given.'),
});
export type LlmSettings = z.infer<typeof LlmSettings>;

/** The model the tutor used; stable in Google's model list. The API's GEMINI_MODEL overrides it. */
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export const DEFAULT_LLM_SETTINGS: LlmSettings = {
  provider: 'gemini',
  model: DEFAULT_GEMINI_MODEL,
  promptVersion: 'hint-v1',
  temperature: 0.2,
  language: 'en',
  timeoutSec: 10,
  tokenBudget: null,
  paused: false,
};

export const HintFallback = z
  .enum(['timeout', 'rejected', 'error', 'budget', 'paused', 'not_configured', 'interrupted'])
  .describe(
    'Why a generated hint was replaced by a scripted one. timeout: no reply in time. rejected: the replies failed the output check. error: the provider failed. budget: the study’s token budget was used up. paused: researchers paused generated hints. not_configured: the provider is not set up on the server. interrupted: the server restarted while the hint was being written.',
  );
export type HintFallback = z.infer<typeof HintFallback>;

export const HintCheck = z
  .enum([
    'passed',
    'empty',
    'too_long',
    'too_many_sentences',
    'code_block',
    'inline_code',
    'code_lines',
    'solution_overlap',
  ])
  .describe(
    'Result of the output check. passed: shown to students. empty: no text. too_long: over 400 characters. too_many_sentences: over 3 sentences. code_block: a fenced code block. inline_code: inline code over one line or 40 characters. code_lines: more than one line that looks like Python. solution_overlap: repeats the reference solution.',
  );
export type HintCheck = z.infer<typeof HintCheck>;

/** Limits of the output check, also stated in the prompt. */
export const HINT_MAX_CHARS = 400;
export const HINT_MAX_SENTENCES = 3;
export const HINT_INLINE_CODE_MAX = 40;
