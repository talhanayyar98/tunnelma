import { z } from 'zod';

import { Id } from '../ids';
import { CODE_LIMIT, RUN_OUTPUT_LIMIT } from '../limits';
import { TaskId } from '../tasks';

const docVersion = z
  .number()
  .int()
  .min(0)
  .describe(
    'Version of the code in the editor; goes up by one with every change. In group sessions, the version of the shared code, counted by the server.',
  );

export const CodeChange = z.object({
  offset: z.number().int().min(0).describe('Character position where the change starts.'),
  deleted: z.number().int().min(0).describe('Number of characters removed at that position.'),
  inserted: z.string().max(CODE_LIMIT).describe('Text inserted at that position.'),
});

export const CodeEditPayload = z.object({
  taskId: TaskId,
  docVersion: docVersion.describe('Version of the code after these changes.'),
  changes: z
    .array(CodeChange)
    .min(1)
    .max(1_000)
    .describe(
      'Changes in the order they happened; applying them one by one to the previous code gives the new code. Grouped per second of typing, so individual keystroke timing is not kept. In group sessions each event holds one member’s changes, and applying the group’s events in docVersion order rebuilds the shared code.',
    ),
});

export const CodeSnapshotPayload = z.object({
  taskId: TaskId,
  docVersion,
  reason: z
    .enum(['open', 'interval', 'run'])
    .describe('open: task opened. interval: every 30 s if the code changed. run: on every run.'),
  code: z.string().max(CODE_LIMIT).describe('The full code.'),
});

export const CodeRunPayload = z.object({
  taskId: TaskId,
  runId: Id.describe('Id of the run; links code.error and test.result to it.'),
  docVersion: docVersion.describe(
    'Version of the code that ran. In group sessions, the shared version when the server allowed the run; the code.snapshot of the run has the exact code.',
  ),
  status: z
    .enum(['ok', 'error', 'timeout'])
    .describe('ok: the code ran. error: it raised an error. timeout: it hit the time limit.'),
  durationMs: z.number().min(0).meta({ description: 'How long the run took.', unit: 'ms' }),
  stdout: z
    .string()
    .max(RUN_OUTPUT_LIMIT)
    .describe(`Printed output, cut to ${String(RUN_OUTPUT_LIMIT)} characters.`),
  stdoutTruncated: z.boolean().describe('True if stdout was cut.'),
  stderr: z
    .string()
    .max(RUN_OUTPUT_LIMIT)
    .describe(`Error output, cut to ${String(RUN_OUTPUT_LIMIT)} characters.`),
  stderrTruncated: z.boolean().describe('True if stderr was cut.'),
});

export const CodeErrorPayload = z.object({
  taskId: TaskId,
  runId: Id.describe('Run this belongs to (see code.run).'),
  errorType: z
    .string()
    .max(100)
    .describe('Python exception name, such as SyntaxError or TypeError.'),
  message: z.string().max(2_000).describe('Error message.'),
  line: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe("Line in the student's code; empty if unknown."),
});

export const TestResultPayload = z.object({
  taskId: TaskId,
  runId: Id.describe('Run this belongs to (see code.run).'),
  passed: z.number().int().min(0).describe('Tests passed.'),
  total: z.number().int().min(0).describe('Tests run.'),
  tests: z
    .array(
      z.object({
        name: z.string().max(200).describe('Test name.'),
        passed: z.boolean().describe('Whether the test passed.'),
        message: z.string().max(1_000).optional().describe('Why it failed; empty if it passed.'),
      }),
    )
    .max(100)
    .describe('Result of each test.'),
});
