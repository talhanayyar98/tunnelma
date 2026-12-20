/**
 * Writing one generated hint: at most two requests within the study's time limit. The second is
 * made after a quick transient failure (from the tutor: rate limits and overload are worth one
 * more try, a slow failure is not) or after a reply that failed the output check, with the reason
 * added. Every request is returned as a record, to be logged as an llm.call event.
 */
import { setTimeout as delay } from 'node:timers/promises';

import type { HintCheck, HintFallback, LlmSettings } from '@tunnelma/shared';

import type { CheckContext } from './check';
import { checkHint, checkProblem } from './check';
import type { HintContext } from './prompt';
import { buildRequest } from './prompt';
import type { Audience } from './prompts';
import type { LlmProvider } from './provider';
import { LlmError } from './provider';

export const MAX_ATTEMPTS = 2;
/** Room for models that count their thinking as output; the check keeps hints short. */
export const MAX_OUTPUT_TOKENS = 1_024;
/** A transient failure is retried only if it came this quickly. */
export const RETRY_WITHIN_MS = 4_000;
const RETRY_PAUSE_MS = 500;

export interface CallRecord {
  callId: string;
  attempt: number;
  startedAt: Date;
  latencyMs: number;
  prompt: string;
  reply?: string;
  check?: HintCheck;
  modelVersion?: string;
  inputTokens?: number;
  outputTokens?: number;
  error?: string;
}

export type WriteResult =
  | { text: string; calls: CallRecord[] }
  | { fallback: Extract<HintFallback, 'timeout' | 'rejected' | 'error'>; calls: CallRecord[] };

export interface WriteInput {
  settings: Pick<
    LlmSettings,
    'model' | 'promptVersion' | 'temperature' | 'language' | 'timeoutSec'
  >;
  audience: Audience;
  context: HintContext;
  check: CheckContext;
}

export interface WriteDeps {
  provider: LlmProvider;
  now: () => Date;
  newId: () => string;
  /** Waits between attempts; replaceable in tests. */
  sleep?: (ms: number) => Promise<void>;
}

const pause = (ms: number): Promise<void> => delay(ms);

export async function writeHint(deps: WriteDeps, input: WriteInput): Promise<WriteResult> {
  const { provider, now } = deps;
  const sleep = deps.sleep ?? pause;
  const started = now().getTime();
  const deadline = started + input.settings.timeoutSec * 1_000;
  const calls: CallRecord[] = [];
  let retryNote: string | undefined;
  let lastFailure: 'timeout' | 'rejected' | 'error' = 'error';

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const remaining = deadline - now().getTime();
    if (remaining <= 0) return { fallback: 'timeout', calls };
    const request = buildRequest(
      input.settings.promptVersion,
      input.audience,
      input.settings.language,
      input.context,
      retryNote,
    );
    const startedAt = now();
    const record: CallRecord = {
      callId: deps.newId(),
      attempt,
      startedAt,
      latencyMs: 0,
      prompt: request.prompt,
    };
    calls.push(record);
    try {
      const reply = await provider.generate({
        model: input.settings.model,
        system: request.system,
        prompt: request.prompt,
        temperature: input.settings.temperature,
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        signal: AbortSignal.timeout(remaining),
      });
      record.latencyMs = now().getTime() - startedAt.getTime();
      record.reply = reply.text;
      if (reply.modelVersion !== undefined) record.modelVersion = reply.modelVersion;
      if (reply.inputTokens !== undefined) record.inputTokens = reply.inputTokens;
      if (reply.outputTokens !== undefined) record.outputTokens = reply.outputTokens;
      const check = checkHint(reply.text, input.check);
      record.check = check;
      if (check === 'passed') return { text: reply.text.trim(), calls };
      lastFailure = 'rejected';
      retryNote = checkProblem(check);
    } catch (error) {
      record.latencyMs = now().getTime() - startedAt.getTime();
      const llmError =
        error instanceof LlmError
          ? error
          : new LlmError(error instanceof Error ? error.message : String(error), false);
      const timedOut = now().getTime() >= deadline || llmError.message === 'no reply in time';
      record.error = timedOut ? 'no reply in time' : llmError.message.slice(0, 500);
      if (timedOut) return { fallback: 'timeout', calls };
      lastFailure = 'error';
      if (!llmError.transient || record.latencyMs > RETRY_WITHIN_MS) {
        return { fallback: 'error', calls };
      }
      await sleep(RETRY_PAUSE_MS);
    }
  }
  return { fallback: lastFailure, calls };
}
