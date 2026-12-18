/**
 * Use of the language model per study and day (UTC): requests, failures, fallbacks and tokens.
 * Counts only, with no ids or texts, for the usage card and the token budget.
 */
import type { HintFallback } from '@tunnelma/shared';

import type { AppContext } from '../../context';
import type { CallRecord } from './write';

export function dayOf(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export async function recordUsage(
  ctx: AppContext,
  studyId: string,
  use: {
    hints?: number;
    trials?: number;
    calls: readonly Pick<CallRecord, 'check' | 'error' | 'inputTokens' | 'outputTokens'>[];
    fallback?: HintFallback;
  },
): Promise<void> {
  const day = dayOf(ctx.now());
  const failed = use.calls.filter(
    (c) => c.error !== undefined || (c.check && c.check !== 'passed'),
  );
  const sum = (key: 'inputTokens' | 'outputTokens') =>
    use.calls.reduce((total, c) => total + (c[key] ?? 0), 0);
  await ctx.c.llmUsage.updateOne(
    { _id: `${studyId}:${day}` },
    {
      $setOnInsert: { studyId, day },
      $inc: {
        hints: use.hints ?? 0,
        trials: use.trials ?? 0,
        calls: use.calls.length,
        failedCalls: failed.length,
        inputTokens: sum('inputTokens'),
        outputTokens: sum('outputTokens'),
        ...(use.fallback && { [`fallbacks.${use.fallback}`]: 1 }),
      },
    },
    { upsert: true },
  );
}

/** Tokens in and out a study has used so far, trials included. */
export async function tokensUsed(ctx: AppContext, studyId: string): Promise<number> {
  const [row] = await ctx.c.llmUsage
    .aggregate<{ total: number }>([
      { $match: { studyId } },
      { $group: { _id: null, total: { $sum: { $add: ['$inputTokens', '$outputTokens'] } } } },
    ])
    .toArray();
  return row?.total ?? 0;
}
