/** Turns a run's result into the code.run, code.error and test.result event payloads. */
import type { PayloadOf } from '@tunnelma/shared';
import { RUN_OUTPUT_LIMIT } from '@tunnelma/shared';

import type { RunResult } from './types';

function cut(text: string, limit: number): { text: string; truncated: boolean } {
  return text.length > limit
    ? { text: text.slice(0, limit), truncated: true }
    : { text, truncated: false };
}

export interface RunPayloads {
  run: PayloadOf<'code.run'>;
  error: PayloadOf<'code.error'> | null;
  tests: PayloadOf<'test.result'> | null;
}

export function runPayloads(
  taskId: string,
  runId: string,
  docVersion: number,
  result: RunResult,
): RunPayloads {
  const stdout = cut(result.stdout, RUN_OUTPUT_LIMIT);
  const stderr = cut(result.stderr, RUN_OUTPUT_LIMIT);
  const run: PayloadOf<'code.run'> = {
    taskId,
    runId,
    docVersion,
    status: result.status,
    durationMs: Math.max(0, result.durationMs),
    stdout: stdout.text,
    stdoutTruncated: stdout.truncated,
    stderr: stderr.text,
    stderrTruncated: stderr.truncated,
  };
  const error: PayloadOf<'code.error'> | null = result.error
    ? {
        taskId,
        runId,
        errorType: cut(result.error.type, 100).text,
        message: cut(result.error.message, 2_000).text,
        ...(result.error.line !== null && result.error.line >= 1 && { line: result.error.line }),
      }
    : null;
  const tests: PayloadOf<'test.result'> | null =
    result.status === 'ok'
      ? {
          taskId,
          runId,
          passed: result.tests.filter((t) => t.passed).length,
          total: result.tests.length,
          tests: result.tests.slice(0, 100).map((t) => ({
            name: cut(t.name, 200).text,
            passed: t.passed,
            ...(t.message !== undefined && { message: cut(t.message, 1_000).text }),
          })),
        }
      : null;
  return { run, error, tests };
}

/** Solved: the code ran and every hidden test passed. */
export function isSolved(result: RunResult): boolean {
  return result.status === 'ok' && result.tests.length > 0 && result.tests.every((t) => t.passed);
}
