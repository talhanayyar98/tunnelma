import { TaskInput } from '@tunnelma/shared';
import { describe, expect, it } from 'vitest';

import {
  codeKey,
  copyOf,
  draftOf,
  draftProblems,
  freeId,
  inputOf,
  NEW_TASK,
  parseTags,
  sameTask,
  slugOf,
} from './draft';
import type { TaskDraft } from './draft';

describe('task drafts', () => {
  it('turn typed topics into tags', () => {
    expect(parseTags(' Loops, strings  loops,,Lists ')).toEqual(['loops', 'strings', 'lists']);
    expect(parseTags('')).toEqual([]);
  });

  it('make ids from titles', () => {
    expect(slugOf('Sum a list!')).toBe('sum-a-list');
    expect(slugOf('  Café  crème ')).toBe('cafe-creme');
    expect(slugOf('!!!')).toBe('');
    expect(slugOf('a'.repeat(80))).toHaveLength(64);
  });

  it('find a free id for a copy', () => {
    expect(freeId('py-a-copy', new Set())).toBe('py-a-copy');
    expect(freeId('py-a-copy', new Set(['py-a-copy', 'py-a-copy-2']))).toBe('py-a-copy-3');
  });

  it('give a valid task input, also for a new task with an id and title', () => {
    const input = inputOf({ ...NEW_TASK, id: 'py-answer', title: ' Answer ', tags: 'functions' });
    expect(TaskInput.parse(input)).toEqual(input);
    expect(input).toMatchObject({ title: 'Answer', language: 'python', tags: ['functions'] });
  });

  it('round-trip a task and copy it under a new id', () => {
    const input = inputOf({ ...NEW_TASK, id: 'py-answer', title: 'Answer', tags: 'a, b' });
    const draft = draftOf(input);
    expect(inputOf(draft)).toEqual(input);
    expect(copyOf(input, new Set(['py-answer-copy']))).toMatchObject({
      id: 'py-answer-copy-2',
      title: 'Answer (copy)',
      solution: input.solution,
    });
  });

  it('count differently typed tags as the same task, and notice code changes', () => {
    const draft = { ...NEW_TASK, tags: 'a, b' };
    expect(sameTask(draft, { ...draft, tags: 'a b' })).toBe(true);
    expect(sameTask(draft, { ...draft, prompt: 'Other.' })).toBe(false);
    const reworded: TaskDraft = { ...draft, prompt: 'Other.' };
    expect(codeKey(draft)).toBe(codeKey(reworded));
    expect(codeKey(draft)).not.toBe(codeKey({ ...draft, solution: 'pass' }));
  });
});

describe('draftProblems', () => {
  const good = { ...NEW_TASK, id: 'py-answer', title: 'Answer' };

  it('finds nothing wrong with a complete task', () => {
    expect(draftProblems(good)).toEqual({});
  });

  it('names each field to fix', () => {
    expect(
      draftProblems({
        ...good,
        id: 'Py Answer',
        title: ' ',
        tags: 'ok, Not_ok',
        prompt: '\n',
        tests: '# none yet\n',
        hints: ['First', '  '],
      }),
    ).toEqual({
      id: 'Use lowercase letters, digits and hyphens, such as py-loops.',
      title: 'Give the task a title.',
      tags: 'Topics use lowercase letters, digits and hyphens.',
      prompt: 'Describe the task for students.',
      tests: 'Add at least one hidden test: a function named test_… that uses assert.',
      hints: 'Hint 2 is empty: write it or remove it.',
    });
    expect(draftProblems({ ...good, id: '' }).id).toBe('Give the task an id.');
  });

  it('notices a test name used in both the example and the hidden tests', () => {
    const exampleTests = 'def test_answer():\n    assert True\n';
    expect(draftProblems({ ...good, exampleTests }).tests).toBe(
      'Each test needs its own name; used twice: test_answer.',
    );
  });
});
