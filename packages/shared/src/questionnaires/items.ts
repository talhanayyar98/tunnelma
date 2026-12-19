import { z } from 'zod';

import { Id, IsoDateTime, Slug } from '../ids';

const base = {
  id: Slug.describe('Item id, stored with each answer.'),
  text: z
    .string()
    .trim()
    .min(1)
    .max(1_000)
    .describe('Question or statement shown to participants.'),
  required: z.boolean().describe('Whether the participant must answer it.'),
};

export const LikertItem = z
  .object({
    type: z.literal('likert'),
    ...base,
    min: z.number().int().min(-100).max(1_000),
    max: z.number().int().min(-100).max(1_000),
    step: z.number().int().min(1).max(100),
    minLabel: z.string().trim().max(60).describe('Label at the low end.'),
    maxLabel: z.string().trim().max(60).describe('Label at the high end.'),
    subscale: Slug.nullable().describe('Subscale the item is scored in; empty if none.'),
    reverse: z.boolean().describe('Score as min + max − answer.'),
  })
  .refine((item) => item.max > item.min, {
    error: 'The top of the scale must be above the bottom.',
  })
  .refine((item) => (item.max - item.min) % item.step === 0, {
    error: 'The step must divide the range evenly.',
  })
  .refine((item) => (item.max - item.min) / item.step <= 100, {
    error: 'A scale can have at most 101 points.',
  });
export type LikertItem = z.infer<typeof LikertItem>;

export const ChoiceItem = z.object({
  type: z.literal('choice'),
  ...base,
  multiple: z.boolean().describe('Whether more than one option can be chosen.'),
  options: z
    .array(z.object({ id: Slug, label: z.string().trim().min(1).max(200) }))
    .min(2)
    .max(20)
    .refine((options) => new Set(options.map((o) => o.id)).size === options.length, {
      error: 'Option ids must be unique.',
    }),
});
export type ChoiceItem = z.infer<typeof ChoiceItem>;

export const TextItem = z.object({
  type: z.literal('text'),
  ...base,
  maxLength: z.number().int().min(1).max(5_000).describe('Longest answer, in characters.'),
});
export type TextItem = z.infer<typeof TextItem>;

export const QuestionnaireItem = z.discriminatedUnion('type', [LikertItem, ChoiceItem, TextItem]);
export type QuestionnaireItem = z.infer<typeof QuestionnaireItem>;

export const QuestionnaireWhen = z
  .enum(['pre', 'post', 'end'])
  .describe(
    'pre: before a session. post: after a session. end: once, after the last session of the study.',
  );
export type QuestionnaireWhen = z.infer<typeof QuestionnaireWhen>;

const items = z
  .array(QuestionnaireItem)
  .min(1)
  .max(100)
  .refine((list) => new Set(list.map((i) => i.id)).size === list.length, {
    error: 'Item ids must be unique.',
  });

export const QuestionnaireVersion = z.object({
  version: z.number().int().min(1).describe('Questionnaire version, counting from 1.'),
  instructions: z.string().max(5_000).describe('Text shown above the items, in Markdown.'),
  items,
  publishedAt: IsoDateTime.describe('When this version was saved.'),
});
export type QuestionnaireVersion = z.infer<typeof QuestionnaireVersion>;

const sessions = z
  .array(z.number().int().min(1).max(20))
  .min(1)
  .max(20)
  .nullable()
  .describe('Scheduled sessions it is shown in; empty for every session.');

export const Questionnaire = z.object({
  id: Id,
  studyId: Id,
  title: z.string().trim().min(1).max(200),
  when: QuestionnaireWhen,
  sessions,
  order: z.number().int().min(0).describe('Order among questionnaires shown at the same time.'),
  versions: z
    .array(QuestionnaireVersion)
    .min(1)
    .describe('Every version the study has used; the last is current.'),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
  synthetic: z.boolean(),
});
export type Questionnaire = z.infer<typeof Questionnaire>;

/** Body of `POST /studies/:id/questionnaires` and `PUT /questionnaires/:id`. */
export const QuestionnaireInput = z.object({
  title: Questionnaire.shape.title,
  when: QuestionnaireWhen,
  sessions,
  instructions: z.string().max(5_000),
  items,
});
export type QuestionnaireInput = z.infer<typeof QuestionnaireInput>;

/** A questionnaire as a participant receives it. */
export const QuestionnaireForm = z.object({
  questionnaireId: Id,
  version: z.number().int().min(1),
  title: z.string(),
  when: QuestionnaireWhen,
  instructions: z.string(),
  items: z.array(QuestionnaireItem),
});
export type QuestionnaireForm = z.infer<typeof QuestionnaireForm>;

export const QuestionnaireAnswer = z.object({
  itemId: Slug.describe('Item answered.'),
  value: z.number().optional().describe('Scale answer; empty for other item types.'),
  text: z.string().max(5_000).optional().describe('Free-text answer; empty for other item types.'),
  choices: z
    .array(Slug)
    .max(20)
    .optional()
    .describe('Chosen option ids; empty for other item types.'),
});
export type QuestionnaireAnswer = z.infer<typeof QuestionnaireAnswer>;

/** What is wrong with an answer; the participant's page words it in the study's language. */
export const ANSWER_PROBLEM_CODES = [
  'unknown_item',
  'answered_twice',
  'required',
  'not_on_scale',
  'not_an_option',
  'too_long',
] as const;
export type AnswerProblemCode = (typeof ANSWER_PROBLEM_CODES)[number];

export interface AnswerProblem {
  itemId: string;
  code: AnswerProblemCode;
  /** The problem in English, for researchers and the API's error details. */
  problem: string;
}

/** Problems with a set of answers, one per item; empty if the answers are complete and valid. */
export function checkAnswers(
  list: readonly QuestionnaireItem[],
  answers: readonly QuestionnaireAnswer[],
): AnswerProblem[] {
  const byId = new Map(answers.map((a) => [a.itemId, a]));
  const problems: AnswerProblem[] = [];
  const add = (itemId: string, code: AnswerProblemCode, problem: string): void => {
    problems.push({ itemId, code, problem });
  };
  const known = new Set(list.map((i) => i.id));
  for (const [i, answer] of answers.entries()) {
    if (!known.has(answer.itemId)) {
      add(answer.itemId, 'unknown_item', 'Not an item of this questionnaire.');
    } else if (answers.findIndex((a) => a.itemId === answer.itemId) !== i) {
      add(answer.itemId, 'answered_twice', 'Answered twice.');
    }
  }
  for (const item of list) {
    const answer = byId.get(item.id);
    const empty =
      !answer ||
      (item.type === 'likert' && answer.value === undefined) ||
      (item.type === 'choice' && (answer.choices ?? []).length === 0) ||
      (item.type === 'text' && (answer.text ?? '').trim() === '');
    if (empty) {
      if (item.required) add(item.id, 'required', 'Please answer this.');
      continue;
    }
    if (item.type === 'likert') {
      const v = answer.value ?? Number.NaN;
      if (!(v >= item.min && v <= item.max && (v - item.min) % item.step === 0)) {
        add(item.id, 'not_on_scale', 'Choose a point on the scale.');
      }
    } else if (item.type === 'choice') {
      const chosen = answer.choices ?? [];
      const valid = new Set(item.options.map((o) => o.id));
      if (chosen.some((c) => !valid.has(c)) || (!item.multiple && chosen.length > 1)) {
        add(item.id, 'not_an_option', 'Choose from the options.');
      }
    } else if ((answer.text ?? '').length > item.maxLength) {
      add(item.id, 'too_long', `Use at most ${String(item.maxLength)} characters.`);
    }
  }
  return problems;
}

/**
 * The answers as stored: one per answered item, in item order, holding only the field its item
 * type uses. Skipped items are left out.
 */
export function storedAnswers(
  list: readonly QuestionnaireItem[],
  answers: readonly QuestionnaireAnswer[],
): QuestionnaireAnswer[] {
  const byId = new Map(answers.map((a) => [a.itemId, a]));
  return list.flatMap((item): QuestionnaireAnswer[] => {
    const answer = byId.get(item.id);
    if (item.type === 'likert') {
      return answer?.value === undefined ? [] : [{ itemId: item.id, value: answer.value }];
    }
    if (item.type === 'choice') {
      const choices = answer?.choices ?? [];
      return choices.length === 0 ? [] : [{ itemId: item.id, choices }];
    }
    const text = answer?.text?.trim() ?? '';
    return text === '' ? [] : [{ itemId: item.id, text }];
  });
}
