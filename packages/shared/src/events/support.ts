import { z } from 'zod';

import { Id } from '../ids';
import { QuestionnaireAnswer, QuestionnaireWhen } from '../questionnaires/items';
import { HintFallback } from '../llm';
import { SupportRuleKind, TriggerOutcome } from '../support';
import { TaskId } from '../tasks';

/** Made by the server: one per trigger, in every condition, whether or not a hint followed. */
export const SupportTriggerPayload = z.object({
  triggerId: Id.describe(
    'Id of this trigger; links it to the hint it led to. In group sessions, the same in every member’s session.',
  ),
  rule: SupportRuleKind,
  reason: z
    .string()
    .max(300)
    .describe('Plain-language reason in the study’s language, such as "3 failed runs in 2 min".'),
  taskId: TaskId.describe('Task on screen when the rule fired.'),
  outcome: TriggerOutcome,
  hintId: Id.optional().describe('Hint given (see hint.shown); empty unless delivered.'),
});

export const HintShownPayload = z.object({
  hintId: Id.describe('Id of the hint; links it to its rating and closing.'),
  triggerId: Id.describe('Trigger that led to it (see support.trigger).'),
  taskId: TaskId,
  kind: z
    .enum(['task', 'template', 'llm', 'generic'])
    .describe(
      "task: one of the task's scripted hints. template: a general hint of the condition. llm: written by a language model (see events_llm_call.csv). generic: the fixed neutral hint, when a generated hint failed and no scripted hint was left.",
    ),
  hintIndex: z
    .number()
    .int()
    .min(1)
    .describe(
      'Position of the hint in its list, from 1. For generated and generic hints: the number of the hint on the task.',
    ),
  text: z.string().max(2_000).describe('Hint text as shown.'),
  why: z.string().max(300).describe('The "Why am I seeing this?" line as shown.'),
  fallback: HintFallback.optional().describe(
    'Why a generated hint was replaced by this one (llm conditions only); empty otherwise.',
  ),
});
export type HintShownPayload = z.infer<typeof HintShownPayload>;

export const HintRatedPayload = z.object({
  hintId: Id.describe('Hint rated (see hint.shown).'),
  rating: z.enum(['helpful', 'not_helpful']).describe('The participant’s rating.'),
});

export const HintClosedPayload = z.object({
  hintId: Id.describe('Hint closed (see hint.shown).'),
  reason: z
    .enum(['dismissed', 'task_changed', 'session_end'])
    .describe(
      'dismissed: the participant closed it. task_changed: they moved to another task. session_end: the session ended.',
    ),
});

export const QuestionnaireResponsePayload = z.object({
  questionnaireId: Id.describe('Questionnaire answered.'),
  version: z.number().int().min(1).describe('Questionnaire version shown.'),
  when: QuestionnaireWhen,
  answers: z
    .array(QuestionnaireAnswer)
    .max(100)
    .describe('One element per answered item; skipped items are left out.'),
  durationMs: z
    .number()
    .min(0)
    .meta({ description: 'Time from showing the questionnaire to sending it.', unit: 'ms' }),
});
