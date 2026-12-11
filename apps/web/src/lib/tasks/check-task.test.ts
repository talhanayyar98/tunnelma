import { describe, expect, it } from 'vitest';

import type { CodeRunner, RunResult } from '../runner/types';
import { checkTask } from './check-task';
import { NEW_TASK } from './draft';

const result = (passed: boolean[], overrides: Partial<RunResult> = {}): RunResult => ({
  status: 'ok',
  durationMs: 5,
  stdout: '',
  stderr: '',
  error: null,
  tests: passed.map((p, i) => ({ name: `test_${String(i + 1)}`, passed: p })),
  ...overrides,
});

/** Answers by the code it gets: the solution's result first, then the starter's. */
function runner(results: Record<string, RunResult>): CodeRunner & { runs: [string, string][] } {
  const runs: [string, string][] = [];
  return {
    runs,
    ready: () => Promise.resolve(),
    run: (code, tests) => {
      runs.push([code, tests]);
      const answer = results[code];
      if (!answer) throw new Error(`Unexpected code: ${code}`);
      return Promise.resolve(answer);
    },
    dispose: () => undefined,
  };
}

const task = { ...NEW_TASK, solution: 'SOLUTION', starterCode: 'STARTER' };

describe('checkTask', () => {
  it('passes when the solution passes every test and the starter fails one', async () => {
    const fake = runner({ SOLUTION: result([true, true]), STARTER: result([true, false]) });
    const check = await checkTask(fake, { ...task, exampleTests: 'def test_e():\n    pass\n' });
    expect(check).toMatchObject({
      ok: true,
      solutionPasses: true,
      starterFails: true,
      problems: [],
    });
    // Both run against the example tests and the hidden ones.
    expect(
      fake.runs.every(([, tests]) => tests.includes('test_e') && tests.includes('test_answer')),
    ).toBe(true);
  });

  it('counts a starter that raises an error as failing', async () => {
    const error = result([], {
      status: 'error',
      error: { type: 'NameError', message: 'x', line: 1 },
    });
    const check = await checkTask(runner({ SOLUTION: result([true]), STARTER: error }), task);
    expect(check.ok).toBe(true);
  });

  it('names the tests the solution fails', async () => {
    const check = await checkTask(
      runner({ SOLUTION: result([true, false, false]), STARTER: result([false]) }),
      task,
    );
    expect(check.problems).toEqual(['The reference solution fails 2 of 3 tests: test_2, test_3.']);
  });

  it('reports a solution that crashes or runs no tests', async () => {
    const crash = result([], {
      status: 'error',
      error: { type: 'SyntaxError', message: 'invalid syntax', line: 2 },
    });
    expect(
      (await checkTask(runner({ SOLUTION: crash, STARTER: result([false]) }), task)).problems,
    ).toEqual(['The reference solution raised SyntaxError on line 2: invalid syntax.']);
    expect(
      (await checkTask(runner({ SOLUTION: result([]), STARTER: result([false]) }), task)).problems,
    ).toEqual(['No tests ran: name each test function test_… .']);
    const slow = result([], { status: 'timeout' });
    expect(
      (await checkTask(runner({ SOLUTION: slow, STARTER: result([false]) }), task)).problems,
    ).toEqual(['The reference solution was stopped: it ran longer than the time limit.']);
  });

  it('asks for a solution, and for a starter that leaves something to solve', async () => {
    const check = await checkTask(runner({ STARTER: result([true]) }), { ...task, solution: ' ' });
    expect(check).toMatchObject({
      ok: false,
      solution: null,
      solutionPasses: false,
      starterFails: false,
    });
    expect(check.problems).toEqual([
      'Add a reference solution: the check runs it against every test.',
      'The starter code already passes every test, so there is nothing to solve.',
    ]);
  });
});
