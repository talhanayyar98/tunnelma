import { describe, expect, it } from 'vitest';

import type { QuestionnaireItem } from './items';
import { checkAnswers, LikertItem, QuestionnaireInput, storedAnswers } from './items';
import { scoreResponse } from './scoring';
import { QUESTIONNAIRE_TEMPLATES } from './templates';

const likert = (id: string, subscale: string | null, reverse = false): QuestionnaireItem => ({
  type: 'likert',
  id,
  text: id,
  required: true,
  min: 1,
  max: 7,
  step: 1,
  minLabel: 'No',
  maxLabel: 'Yes',
  subscale,
  reverse,
});

describe('templates', () => {
  it('are valid questionnaires', () => {
    for (const template of QUESTIONNAIRE_TEMPLATES) {
      expect(QuestionnaireInput.safeParse(template.questionnaire).success, template.id).toBe(true);
    }
  });

  it('give NASA-TLX six 0–100 scales in steps of 5', () => {
    const tlx = QUESTIONNAIRE_TEMPLATES.find((t) => t.id === 'nasa-tlx');
    const items = tlx?.questionnaire.items ?? [];
    expect(items.map((i) => i.id)).toEqual([
      'mental',
      'physical',
      'temporal',
      'performance',
      'effort',
      'frustration',
    ]);
    for (const item of items) expect(item).toMatchObject({ min: 0, max: 100, step: 5 });
  });
});

describe('LikertItem', () => {
  it('needs a step that divides the range', () => {
    const item = likert('a', null);
    expect(LikertItem.safeParse(item).success).toBe(true);
    expect(LikertItem.safeParse({ ...item, step: 4 }).success).toBe(false);
    expect(LikertItem.safeParse({ ...item, max: 1 }).success).toBe(false);
  });
});

describe('checkAnswers', () => {
  const items: QuestionnaireItem[] = [
    likert('a', null),
    {
      type: 'choice',
      id: 'b',
      text: 'b',
      required: false,
      multiple: false,
      options: [
        { id: 'x', label: 'X' },
        { id: 'y', label: 'Y' },
      ],
    },
    { type: 'text', id: 'c', text: 'c', required: true, maxLength: 5 },
  ];

  it('accepts complete answers and skipped optional items', () => {
    expect(
      checkAnswers(items, [
        { itemId: 'a', value: 3 },
        { itemId: 'c', text: 'ok' },
      ]),
    ).toEqual([]);
  });

  it('lists missing, out-of-range and invalid answers', () => {
    const problems = checkAnswers(items, [
      { itemId: 'a', value: 8 },
      { itemId: 'b', choices: ['x', 'y'] },
      { itemId: 'c', text: '   ' },
    ]);
    expect(problems.map((p) => p.itemId)).toEqual(['a', 'b', 'c']);
    expect(checkAnswers(items, [{ itemId: 'c', text: 'too long' }]).map((p) => p.itemId)).toEqual([
      'a',
      'c',
    ]);
  });

  it('refuses answers to unknown items and items answered twice', () => {
    const problems = checkAnswers(items, [
      { itemId: 'a', value: 3 },
      { itemId: 'a', value: 4 },
      { itemId: 'zz', value: 1 },
      { itemId: 'c', text: 'ok' },
    ]);
    expect(problems).toEqual([
      { itemId: 'a', code: 'answered_twice', problem: 'Answered twice.' },
      { itemId: 'zz', code: 'unknown_item', problem: 'Not an item of this questionnaire.' },
    ]);
  });

  it('stores only the field each item type uses, in item order, without skipped items', () => {
    expect(
      storedAnswers(items, [
        { itemId: 'c', text: ' fine ', value: 2 },
        { itemId: 'b', choices: [] },
        { itemId: 'a', value: 5, text: 'x' },
      ]),
    ).toEqual([
      { itemId: 'a', value: 5 },
      { itemId: 'c', text: 'fine' },
    ]);
  });
});

describe('scoreResponse', () => {
  it('averages each subscale, reverse-scoring where marked', () => {
    const items = [
      likert('a', 'one'),
      likert('b', 'one', true),
      likert('c', 'two'),
      likert('d', null),
    ];
    const scores = scoreResponse(items, [
      { itemId: 'a', value: 6 },
      { itemId: 'b', value: 2 }, // reversed: 1 + 7 - 2 = 6
      { itemId: 'd', value: 1 },
    ]);
    expect(scores).toEqual([
      { subscale: 'one', mean: 6, answered: 2, items: 2 },
      { subscale: 'two', mean: null, answered: 0, items: 1 },
    ]);
  });

  it('gives the raw TLX as the mean of the six scales', () => {
    const tlx = QUESTIONNAIRE_TEMPLATES.find((t) => t.id === 'nasa-tlx')?.questionnaire.items ?? [];
    const values = [50, 10, 70, 25, 60, 15];
    const answers = tlx.map((item, i) => ({ itemId: item.id, value: values[i] ?? 0 }));
    expect(scoreResponse(tlx, answers)).toEqual([
      { subscale: 'workload', mean: 38.333, answered: 6, items: 6 },
    ]);
  });
});
