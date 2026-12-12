/**
 * "Test this task": the reference solution must pass every test, and the starter code must fail
 * at least one, or there is nothing to solve. Both run in the browser, as students' code does.
 */
import { testsOf } from '@tunnelma/shared';

import type { CodeRunner, RunResult } from '../runner/types';
import type { TaskDraft } from './draft';

export interface TaskCheck {
  /** Empty when there is no solution to run. */
  solution: RunResult | null;
  starter: RunResult;
  /** The reference solution ran and passed every test (at least one). */
  solutionPasses: boolean;
  /** The starter code fails at least one test, or raises an error before them. */
  starterFails: boolean;
  /** What is wrong, in words; empty if the task passed. */
  problems: string[];
  ok: boolean;
}

type Checked = Pick<TaskDraft, 'solution' | 'starterCode' | 'tests' | 'exampleTests'>;

function crashed(result: RunResult): string | null {
  if (result.status === 'timeout') return 'was stopped: it ran longer than the time limit';
  if (result.status === 'error') {
    const error = result.error;
    if (!error) return 'raised an error';
    const line = error.line === null ? '' : ` on line ${String(error.line)}`;
    return `raised ${error.type}${line}: ${error.message}`;
  }
  return null;
}

function passesAll(result: RunResult): boolean {
  return result.status === 'ok' && result.tests.length > 0 && result.tests.every((t) => t.passed);
}

function list(names: string[]): string {
  return names.length <= 3 ? names.join(', ') : `${names.slice(0, 3).join(', ')} and others`;
}

export async function checkTask(runner: CodeRunner, task: Checked): Promise<TaskCheck> {
  const tests = testsOf(task);
  const problems: string[] = [];
  let solution: RunResult | null = null;
  if (task.solution.trim() === '') {
    problems.push('Add a reference solution: the check runs it against every test.');
  } else {
    solution = await runner.run(task.solution, tests);
    const crash = crashed(solution);
    const failed = solution.tests.filter((t) => !t.passed).map((t) => t.name);
    if (crash) problems.push(`The reference solution ${crash}.`);
    else if (solution.tests.length === 0)
      problems.push('No tests ran: name each test function test_… .');
    else if (failed.length > 0)
      problems.push(
        `The reference solution fails ${String(failed.length)} of ${String(solution.tests.length)} tests: ${list(failed)}.`,
      );
  }
  const starter = await runner.run(task.starterCode, tests);
  const starterFails = !passesAll(starter);
  if (!starterFails) {
    problems.push('The starter code already passes every test, so there is nothing to solve.');
  }
  const solutionPasses = solution !== null && passesAll(solution);
  return { solution, starter, solutionPasses, starterFails, problems, ok: problems.length === 0 };
}
