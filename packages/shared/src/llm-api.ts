/** What researchers ask the API about generated hints: providers, prompts, trials and usage. */
import { z } from 'zod';

import { HintCheck, HintFallback, LlmModel, LlmProviderId, PromptVersion } from './llm';
import { SupportRuleKind } from './support';
import { TaskId } from './tasks';

/** Who a hint is for: one student, or a group sharing an editor. */
export const HintAudience = z.enum(['solo', 'group']);
export type HintAudience = z.infer<typeof HintAudience>;

/** How each provider is named to participants, in the consent text and the recording panel. */
export const LLM_PROVIDER_NAMES: Record<LlmProviderId, string> = {
  gemini: 'Google (the Gemini API)',
  openai_compatible: 'the language model server the researchers set up for this study',
  fake: 'a test model on this server',
};

/** A provider set up on this server, as `GET /llm/providers` lists it. Keys are never sent. */
export const LlmProviderInfo = z.object({
  id: LlmProviderId,
  defaultModel: LlmModel,
});
export type LlmProviderInfo = z.infer<typeof LlmProviderInfo>;

export const LlmProvidersResponse = z.object({ providers: z.array(LlmProviderInfo) });
export type LlmProvidersResponse = z.infer<typeof LlmProvidersResponse>;

export const PromptVersionInfo = z.object({
  version: PromptVersion,
  system: z.object({ solo: z.string(), group: z.string() }),
  sha256: z.object({ solo: z.string(), group: z.string() }),
  /** The fixed neutral hint, when no other hint is left. */
  generic: z.object({ en: z.string(), fi: z.string() }),
});
export type PromptVersionInfo = z.infer<typeof PromptVersionInfo>;

export const LlmPromptsResponse = z.object({ prompts: z.array(PromptVersionInfo) });
export type LlmPromptsResponse = z.infer<typeof LlmPromptsResponse>;

/** What went wrong in the sample run of a trial, as a student would see it. */
export const TryProblem = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('error'),
    errorType: z.string().trim().min(1).max(100),
    message: z.string().max(500),
    line: z.number().int().min(1).optional(),
  }),
  z.object({
    kind: z.literal('tests'),
    failed: z
      .array(z.object({ name: z.string().trim().min(1).max(200), message: z.string().max(500) }))
      .min(1)
      .max(3),
  }),
  z.object({ kind: z.literal('timeout') }),
]);
export type TryProblem = z.infer<typeof TryProblem>;

/** Body of `POST /studies/:id/llm/try`: sample input for one hint, with the study's settings. */
export const LlmTryRequest = z.object({
  taskId: TaskId,
  code: z.string().max(20_000),
  latest: TryProblem.nullable(),
  audience: HintAudience,
  rule: SupportRuleKind,
});
export type LlmTryRequest = z.infer<typeof LlmTryRequest>;

/** One request to the model, as an llm.call event would record it. */
export const LlmTryCall = z.object({
  attempt: z.number().int().min(1),
  prompt: z.string(),
  reply: z.string().optional(),
  check: HintCheck.optional(),
  latencyMs: z.number().min(0),
  modelVersion: z.string().optional(),
  inputTokens: z.number().int().min(0).optional(),
  outputTokens: z.number().int().min(0).optional(),
  error: z.string().optional(),
});
export type LlmTryCall = z.infer<typeof LlmTryCall>;

export const LlmTryResponse = z.object({
  provider: LlmProviderId,
  model: LlmModel,
  promptVersion: PromptVersion,
  /** The system prompt sent with the request. */
  system: z.string(),
  calls: z.array(LlmTryCall),
  /** The hint a participant would see; empty when it would fall back. */
  hint: z.string().nullable(),
  fallback: HintFallback.nullable(),
});
export type LlmTryResponse = z.infer<typeof LlmTryResponse>;

const count = z.number().int().min(0);

/** A study's use of its model on one day (UTC), trials included. */
export const LlmUsageDay = z.object({
  day: z.iso.date(),
  hints: count,
  calls: count,
  failedCalls: count,
  fallbacks: z.partialRecord(HintFallback, count),
  trials: count,
  inputTokens: count,
  outputTokens: count,
});
export type LlmUsageDay = z.infer<typeof LlmUsageDay>;

export const LlmUsageResponse = z.object({
  /** Newest first. */
  days: z.array(LlmUsageDay),
  /** Tokens in and out so far. */
  used: count,
  budget: z.number().int().nullable(),
});
export type LlmUsageResponse = z.infer<typeof LlmUsageResponse>;
