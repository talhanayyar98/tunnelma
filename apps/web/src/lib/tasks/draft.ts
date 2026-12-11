/** A task as the editor holds it, and the conversions to and from what the API sends. */
import type { TaskDifficulty, TaskInput } from '@tunnelma/shared';
import { HINTS_MAX, Slug, testNames, testsOf } from '@tunnelma/shared';

export interface TaskDraft {
  id: string;
  title: string;
  difficulty: TaskDifficulty;
  /** As typed: topics separated by commas. */
  tags: string;
  prompt: string;
  starterCode: string;
  tests: string;
  exampleTests: string;
  hints: string[];
  solution: string;
}

/** A small task that works, so a new one starts from the shape every task has. */
export const NEW_TASK: TaskDraft = {
  id: '',
  title: '',
  difficulty: 'easy',
  tags: '',
  prompt: 'Write a function `answer()` that returns the number 42.\n',
  starterCode: 'def answer():\n    # Your code here\n    pass\n',
  tests:
    '# Hidden tests: functions named test_… that use assert. They run after the code,\n' +
    '# so they can call its functions.\n\n' +
    'def test_answer():\n    assert answer() == 42\n',
  exampleTests: '',
  hints: ['Use `return` to give the number back.'],
  solution: 'def answer():\n    return 42\n',
};

type TaskFields = Omit<TaskInput, 'language'> & { language?: string };

export function draftOf(task: TaskFields): TaskDraft {
  return {
    id: task.id,
    title: task.title,
    difficulty: task.difficulty,
    tags: task.tags.join(', '),
    prompt: task.prompt,
    starterCode: task.starterCode,
    tests: task.tests,
    exampleTests: task.exampleTests,
    hints: [...task.hints],
    solution: task.solution,
  };
}

/** Topics from what was typed: split at commas or spaces, in lower case, each once. */
export function parseTags(text: string): string[] {
  const tags = text
    .split(/[\s,]+/)
    .map((tag) => tag.trim().toLowerCase())
    .filter((tag) => tag !== '');
  return [...new Set(tags)];
}

export function inputOf(draft: TaskDraft): TaskInput {
  return {
    id: draft.id.trim(),
    title: draft.title.trim(),
    language: 'python',
    difficulty: draft.difficulty,
    tags: parseTags(draft.tags),
    prompt: draft.prompt,
    starterCode: draft.starterCode,
    tests: draft.tests,
    exampleTests: draft.exampleTests,
    hints: draft.hints.map((hint) => hint.trim()),
    solution: draft.solution,
  };
}

/** Whether two drafts would save the same task (tags typed differently count as the same). */
export function sameTask(a: TaskDraft, b: TaskDraft): boolean {
  return JSON.stringify(inputOf(a)) === JSON.stringify(inputOf(b));
}

/** A task id from a title: "Sum a list!" gives "sum-a-list". */
export function slugOf(title: string): string {
  return title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 64)
    .replace(/^-+|-+$/g, '');
}

/** The first id not taken: `py-loops-copy`, then `py-loops-copy-2`, … */
export function freeId(base: string, taken: ReadonlySet<string>): string {
  const stem = base.slice(0, 57);
  if (!taken.has(stem)) return stem;
  for (let n = 2; ; n += 1) {
    const id = `${stem}-${String(n)}`;
    if (!taken.has(id)) return id;
  }
}

/** A copy of a task to edit and save under a new id. */
export function copyOf(task: TaskFields, taken: ReadonlySet<string>): TaskDraft {
  return {
    ...draftOf(task),
    id: freeId(`${task.id}-copy`, taken),
    title: `${task.title} (copy)`.slice(0, 120),
  };
}

/** What "Test this task" runs: a passing check stays valid while these are unchanged. */
export function codeKey(
  draft: Pick<TaskDraft, 'starterCode' | 'tests' | 'exampleTests' | 'solution'>,
): string {
  return JSON.stringify([draft.starterCode, draft.tests, draft.exampleTests, draft.solution]);
}

export type DraftField = 'id' | 'title' | 'tags' | 'prompt' | 'tests' | 'hints';

/** What must be fixed before the task can be saved, by field, in words for researchers. */
export function draftProblems(draft: TaskDraft): Partial<Record<DraftField, string>> {
  const problems: Partial<Record<DraftField, string>> = {};
  const input = inputOf(draft);
  if (input.id === '') problems.id = 'Give the task an id.';
  else if (!Slug.safeParse(input.id).success)
    problems.id = 'Use lowercase letters, digits and hyphens, such as py-loops.';
  if (input.title === '') problems.title = 'Give the task a title.';
  if (input.tags.some((tag) => !Slug.safeParse(tag).success))
    problems.tags = 'Topics use lowercase letters, digits and hyphens.';
  else if (input.tags.length > 10) problems.tags = 'Use at most 10 topics.';
  if (input.prompt.trim() === '') problems.prompt = 'Describe the task for students.';
  const names = testNames(testsOf(input));
  const twice = [...new Set(names.filter((name, i) => names.indexOf(name) !== i))];
  if (testNames(input.tests).length === 0)
    problems.tests = 'Add at least one hidden test: a function named test_… that uses assert.';
  else if (twice.length > 0)
    problems.tests = `Each test needs its own name; used twice: ${twice.join(', ')}.`;
  const empty = input.hints.findIndex((hint) => hint === '');
  if (empty >= 0) problems.hints = `Hint ${String(empty + 1)} is empty: write it or remove it.`;
  else if (input.hints.length > HINTS_MAX)
    problems.hints = `Use at most ${String(HINTS_MAX)} hints.`;
  return problems;
}
