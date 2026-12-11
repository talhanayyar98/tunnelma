import type { QuestionnaireInput } from '@tunnelma/shared';
import { QUESTIONNAIRE_TEMPLATES } from '@tunnelma/shared';
import { describe, expect, it } from 'vitest';

import {
  blankItem,
  freeId,
  inputProblems,
  moved,
  scalePoints,
  shownLabel,
  withType,
} from './questionnaire';

describe('items', () => {
  it('get the first free id', () => {
    expect(freeId([])).toBe('item-1');
    expect(freeId(['item-1', 'item-3'])).toBe('item-2');
  });

  it('change type but keep id, text and whether they are required', () => {
    const item = { ...blankItem('likert', []), text: 'How sure were you?', required: false };
    expect(withType(item, 'text')).toEqual({
      type: 'text',
      id: 'item-1',
      text: 'How sure were you?',
      required: false,
      maxLength: 1_000,
    });
    expect(withType(item, 'likert')).toBe(item);
  });

  it('move within the list', () => {
    expect(moved(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    expect(moved(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'c', 'b']);
    expect(moved(['a', 'b'], 1, 2)).toEqual(['a', 'b']);
  });

  it('give a scale its points', () => {
    expect(scalePoints({ min: 1, max: 5, step: 1 })).toEqual([1, 2, 3, 4, 5]);
    expect(scalePoints({ min: 0, max: 100, step: 5 })).toHaveLength(21);
  });
});

describe('shownLabel', () => {
  it('says when participants see it', () => {
    expect(shownLabel({ when: 'pre', sessions: null })).toBe('Before every session');
    expect(shownLabel({ when: 'post', sessions: [2] })).toBe('After session 2');
    expect(shownLabel({ when: 'post', sessions: [1, 2, 4] })).toBe('After sessions 1, 2 and 4');
    expect(shownLabel({ when: 'end', sessions: null })).toBe('Once, after the last session');
  });
});

describe('inputProblems', () => {
  const template = QUESTIONNAIRE_TEMPLATES.find((t) => t.id === 'nasa-tlx');
  if (!template) throw new Error('No NASA-TLX template.');
  const tlx: QuestionnaireInput = template.questionnaire;

  it('is empty for a valid questionnaire', () => {
    expect(inputProblems(tlx)).toEqual([]);
  });

  it('names the item and field that are wrong', () => {
    const [first, ...rest] = tlx.items;
    if (first?.type !== 'likert') throw new Error('Expected a scale.');
    const problems = inputProblems({
      ...tlx,
      title: '',
      items: [{ ...first, step: 7 }, ...rest],
    });
    expect(problems).toHaveLength(2);
    expect(problems[0]).toMatch(/^Title: /);
    expect(problems[1]).toBe(
      'Item 1 “Mental demand: how mentally demanding wa…”: The step must divide the range evenly.',
    );
  });
});
