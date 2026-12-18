import { z } from 'zod';

import { Id } from '../ids';
import { HintCheck, LlmProviderId, PromptVersion } from '../llm';

const tokens = (description: string) =>
  z.number().int().min(0).optional().meta({ description, unit: 'tokens' });

/**
 * Made by the server: one per request to the language model while writing a generated hint. In
 * group sessions, the same call is stored in every member's session.
 */
export const LlmCallPayload = z.object({
  callId: Id.describe('Id of this request; the same in every group member’s session.'),
  hintId: Id.describe('Hint being written (see hint.shown and hints.csv).'),
  triggerId: Id.describe('Trigger that asked for the hint (see support.trigger).'),
  attempt: z
    .number()
    .int()
    .min(1)
    .describe('1 for the first request for this hint, 2 for a retry.'),
  provider: LlmProviderId,
  model: z.string().max(100).describe('Model the study asked for.'),
  modelVersion: z
    .string()
    .max(200)
    .optional()
    .describe('Model version the provider reported using; empty if it did not say.'),
  promptVersion: PromptVersion,
  promptSha256: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .describe('SHA-256 of the exact system prompt used (the export has its text).'),
  temperature: z.number().min(0).max(1).describe('Sampling temperature.'),
  prompt: z
    .string()
    .max(30_000)
    .describe(
      'The request as sent, after the system prompt: task, code, latest error or failed tests, reason and earlier hints. Never ids, check-in answers, signals or the reference solution.',
    ),
  reply: z.string().max(20_000).optional().describe('The reply as received; empty if none came.'),
  check: HintCheck.optional().describe(
    'Result of the output check on the reply; empty if no reply came.',
  ),
  latencyMs: z
    .number()
    .min(0)
    .meta({ description: 'From sending the request to the reply or the failure.', unit: 'ms' }),
  inputTokens: tokens('Tokens in the request, as the provider counted them.'),
  outputTokens: tokens('Tokens in the reply, as the provider counted them.'),
  error: z
    .string()
    .max(500)
    .optional()
    .describe('Why the request failed, such as a timeout or an HTTP status; empty if it did not.'),
});
export type LlmCallPayload = z.infer<typeof LlmCallPayload>;
