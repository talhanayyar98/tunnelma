/**
 * Support: the rules that decide when a participant gets a hint, per condition. Rules look only at
 * task-level events (runs, errors, test results, coarse pauses and check-in answers), never at
 * typing rhythm or mouse movement, so they are allowed in course mode (docs/ethics/biometrics.md).
 */
import { z } from 'zod';

import { Slug } from './ids';

export const SupportType = z
  .enum(['none', 'scripted', 'llm'])
  .describe(
    'none: triggers are only logged. scripted: researcher-written hints. llm: hints written by a language model, with scripted hints when it fails.',
  );
export type SupportType = z.infer<typeof SupportType>;

export const SupportRuleKind = z
  .enum(['failed_runs', 'idle_after_error', 'checkin_answer', 'estimated_state'])
  .describe(
    'failed_runs: several failed runs in a short time. idle_after_error: no editing for a while after a failed run. checkin_answer: a check-in answered with one of the chosen options. estimated_state: the study’s model estimated, several times in a row, that the participant is struggling.',
  );
export type SupportRuleKind = z.infer<typeof SupportRuleKind>;

export const SupportRule = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('failed_runs'),
    count: z.number().int().min(2).max(20).describe('Failed runs needed…'),
    windowSec: z.number().int().min(10).max(3600).describe('…within this many seconds.'),
  }),
  z.object({
    kind: z.literal('idle_after_error'),
    idleSec: z
      .number()
      .int()
      .min(10)
      .max(3600)
      .describe('Seconds without editing after a failed run.'),
  }),
  z.object({
    kind: z.literal('checkin_answer'),
    itemIds: z.array(Slug).min(1).max(12).describe('Check-in options that trigger support.'),
  }),
  z.object({
    kind: z.literal('estimated_state'),
    minProbability: z
      .number()
      .min(0.5)
      .max(0.99)
      .describe('Estimated probability of struggling needed…'),
    inARow: z.number().int().min(1).max(10).describe('…in this many estimates in a row.'),
  }),
]);
export type SupportRule = z.infer<typeof SupportRule>;

export const SupportConfig = z.object({
  type: SupportType,
  rules: z
    .array(SupportRule)
    .max(4)
    .refine((rules) => new Set(rules.map((r) => r.kind)).size === rules.length, {
      error: 'Each kind of rule can be used once.',
    })
    .describe('When support is triggered. Triggers are logged in every condition.'),
  cooldownSec: z
    .number()
    .int()
    .min(0)
    .max(3600)
    .describe('Minimum seconds between two hints for the same participant.'),
  graceSec: z
    .number()
    .int()
    .min(0)
    .max(3600)
    .describe('No hint in the first seconds after a task is opened.'),
  maxPerTask: z.number().int().min(1).max(20).describe('Most hints a participant gets per task.'),
  templates: z
    .array(z.string().trim().min(1).max(1_000))
    .max(20)
    .describe('General hint texts, given in order once a task has no scripted hints left.'),
});
export type SupportConfig = z.infer<typeof SupportConfig>;

export const DEFAULT_SUPPORT: SupportConfig = {
  type: 'none',
  rules: [
    { kind: 'failed_runs', count: 3, windowSec: 120 },
    { kind: 'idle_after_error', idleSec: 90 },
    { kind: 'checkin_answer', itemIds: ['frustrated', 'confused'] },
  ],
  cooldownSec: 180,
  graceSec: 60,
  maxPerTask: 3,
  templates: [],
};

/**
 * The estimate rule's settings when it is switched on. It is off by default, needs the study's
 * state estimation and works in solo conditions only.
 */
export const DEFAULT_ESTIMATE_RULE: Extract<SupportRule, { kind: 'estimated_state' }> = {
  kind: 'estimated_state',
  minProbability: 0.7,
  inARow: 2,
};

export const TriggerOutcome = z
  .enum(['delivered', 'logged_only', 'cooldown', 'too_early', 'task_limit', 'no_hint_left'])
  .describe(
    'delivered: a hint was given. logged_only: the condition gives no support. cooldown: too soon after the last hint. too_early: the task had only just opened. task_limit: the most hints for this task were given. no_hint_left: no scripted hint was left to give.',
  );
export type TriggerOutcome = z.infer<typeof TriggerOutcome>;

/** A number of seconds for people: "2 min", or "45 s" if not whole minutes. */
export function formatSeconds(sec: number): string {
  return sec % 60 === 0 ? `${String(sec / 60)} min` : `${String(sec)} s`;
}

/** "a", "a and b", "a, b and c". */
function listOf(words: readonly string[]): string {
  return words.length < 2
    ? (words[0] ?? '')
    : `${words.slice(0, -1).join(', ')} and ${words.at(-1) ?? ''}`;
}

/**
 * Why a rule fired, in plain language: logged with the trigger and shown under a hint as "Why am
 * I seeing this?". `answer` is the label of the check-in answer, for that rule. `signals` names
 * the signals an estimate also used, such as "camera", for the estimate rule.
 */
export function supportReason(
  rule: SupportRule,
  answer?: string,
  signals: readonly string[] = [],
): string {
  switch (rule.kind) {
    case 'failed_runs':
      return `${String(rule.count)} failed runs in ${formatSeconds(rule.windowSec)}`;
    case 'idle_after_error':
      return `No editing for ${formatSeconds(rule.idleSec)} after a failed run`;
    case 'checkin_answer':
      return `You answered “${answer ?? 'a chosen answer'}” in a check-in`;
    case 'estimated_state':
      return `An estimate from your recent ${listOf(['runs', 'check-ins', ...signals])} suggested you might be stuck`;
  }
}
