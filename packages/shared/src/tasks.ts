import { z } from 'zod';

import { Id, IsoDateTime, Slug } from './ids';

export const TaskId = Slug.describe('Task id, such as py-loops.');
export type TaskId = z.infer<typeof TaskId>;

/** First 12 hex characters of the SHA-256 of a task's content: changes whenever the task does. */
export const TaskVersion = z
  .string()
  .regex(/^[0-9a-f]{12}$/)
  .describe('Version of the task: a hash of its content, so any change gives a new version.');

export const TaskRevision = z
  .number()
  .int()
  .min(1)
  .describe('Revision of the task, counting from 1: the same version as a number people can read.');

export const TaskDifficulty = z.enum(['easy', 'medium', 'hard']);
export type TaskDifficulty = z.infer<typeof TaskDifficulty>;

export const TaskStatus = z
  .enum(['active', 'archived'])
  .describe('archived: kept for the studies that used it, but not offered for new ones.');

export const TaskSource = z
  .enum(['bundled', 'dashboard', 'import'])
  .describe('bundled: shipped with Tunnelma. dashboard: made in the editor. import: from YAML.');

export const HINTS_MAX = 10;
export const HINT_MAX_LENGTH = 1_000;

/**
 * Everything a task version covers: what a student sees or is tested on, and the scripted hints.
 * Changing any of it gives a new version. The reference solution is not part of it.
 */
export const TaskContent = z.object({
  id: TaskId,
  title: z.string().trim().min(1).max(120).describe('Task title.'),
  language: z.literal('python').describe('Programming language of the task.'),
  difficulty: TaskDifficulty.describe('Rough difficulty.'),
  tags: z.array(Slug).max(10).describe('Topics, such as loops or strings.'),
  prompt: z.string().min(1).max(20_000).describe('Task description in Markdown.'),
  starterCode: z.string().max(20_000).describe('Code the editor starts with.'),
  tests: z
    .string()
    .min(1)
    .max(50_000)
    .describe('Hidden Python tests: functions named test_* that use assert.'),
  exampleTests: z
    .string()
    .max(20_000)
    .describe('Python tests students can read; they run with the hidden ones. Empty if none.'),
  hints: z
    .array(z.string().trim().min(1).max(HINT_MAX_LENGTH))
    .max(HINTS_MAX)
    .describe('Scripted hints in Markdown, in the order they are given.'),
});
export type TaskContent = z.infer<typeof TaskContent>;

/** A task as the browser receives it. Hints and the reference solution stay on the server. */
export const Task = TaskContent.omit({ hints: true }).extend({
  version: TaskVersion,
  revision: TaskRevision,
});
export type Task = z.infer<typeof Task>;

/** A task without its content, for lists. */
export const TaskSummary = Task.pick({
  id: true,
  version: true,
  revision: true,
  title: true,
  language: true,
  difficulty: true,
  tags: true,
});
export type TaskSummary = z.infer<typeof TaskSummary>;

/** One row of `task_versions.csv`: a task version a study used. */
export const TaskVersionRow = TaskSummary.extend({
  hints: z.number().int().min(0).describe('Number of scripted hints in this version.'),
  createdAt: IsoDateTime.describe('When this version was saved.'),
});
export type TaskVersionRow = z.infer<typeof TaskVersionRow>;

/** A saved version, as researchers see it. Versions never change once saved. */
export const TaskVersionRecord = TaskContent.extend({
  version: TaskVersion,
  revision: TaskRevision,
  createdBy: Id.nullable().describe('Researcher who saved it; empty for bundled tasks.'),
  createdAt: IsoDateTime,
});
export type TaskVersionRecord = z.infer<typeof TaskVersionRecord>;

/** A task's current state for researchers, with its reference solution. */
export const TaskDetail = TaskVersionRecord.extend({
  status: TaskStatus,
  source: TaskSource,
  solution: z.string().max(50_000).describe('Reference solution; never sent to students.'),
  testedVersion: TaskVersion.nullable().describe(
    'Latest version whose solution passed every test in "Test this task"; empty if none.',
  ),
  updatedAt: IsoDateTime,
});
export type TaskDetail = z.infer<typeof TaskDetail>;

const solution = z.string().max(50_000).describe('Reference solution; never sent to students.');

/** Body of `POST /tasks` (and `PUT /tasks/:id`, where the id must match). */
export const TaskInput = TaskContent.extend({ solution });
export type TaskInput = z.infer<typeof TaskInput>;

// YAML files. A task file and the editor use the same fields, so tasks move freely between them.

export const TASK_FILE_FORMAT = 'tunnelma-task/1';
export const TASK_SET_FILE_FORMAT = 'tunnelma-task-set/1';

const taskFileFields = {
  ...TaskContent.shape,
  exampleTests: TaskContent.shape.exampleTests.default(''),
  hints: TaskContent.shape.hints.default([]),
  solution: solution.default(''),
};

/** One task in a YAML file: `<id>.task.yaml`. */
export const TaskFile = z.strictObject({
  format: z.literal(TASK_FILE_FORMAT),
  ...taskFileFields,
});
export type TaskFile = z.output<typeof TaskFile>;

/** A task set with its tasks in one YAML file. */
export const TaskSetFile = z.strictObject({
  format: z.literal(TASK_SET_FILE_FORMAT),
  title: z.string().trim().min(1).max(200),
  description: z.string().max(2_000).default(''),
  tasks: z.array(z.strictObject(taskFileFields)).min(1).max(50),
});
export type TaskSetFile = z.output<typeof TaskSetFile>;

/** Names of the test functions in Python test code (`def test_…`). */
export function testNames(code: string): string[] {
  return [...code.matchAll(/^def\s+(test_\w*)\s*\(/gm)].map((match) => match[1] ?? '');
}

/** The tests a run executes: the example tests students can read, then the hidden ones. */
export function testsOf(content: Pick<TaskContent, 'exampleTests' | 'tests'>): string {
  return content.exampleTests.trim() === ''
    ? content.tests
    : `${content.exampleTests.trimEnd()}\n\n\n${content.tests}`;
}

// API bodies (researchers).

export const TaskListItem = TaskSummary.extend({
  status: TaskStatus,
  source: TaskSource,
  hints: z.number().int().min(0),
  testedVersion: TaskVersion.nullable(),
  updatedAt: IsoDateTime,
  studies: z.number().int().min(0).describe('Studies that use or used the task.'),
  taskSets: z.number().int().min(0).describe('Task sets that contain the task.'),
});
export type TaskListItem = z.infer<typeof TaskListItem>;

export const TaskListResponse = z.object({ tasks: z.array(TaskListItem) });
export type TaskListResponse = z.infer<typeof TaskListResponse>;

export const TaskVersionSummary = z.object({
  version: TaskVersion,
  revision: TaskRevision,
  createdAt: IsoDateTime,
  createdBy: z.string().nullable().describe('Name of the researcher who saved it.'),
  studies: z
    .array(z.object({ id: Id, slug: Slug, title: z.string() }))
    .describe('Studies whose sessions or schedule use this version.'),
});
export type TaskVersionSummary = z.infer<typeof TaskVersionSummary>;

export const TaskUsage = z.object({
  sessions: z.number().int().min(0),
  studies: z.number().int().min(0),
  taskSets: z.number().int().min(0),
});
export type TaskUsage = z.infer<typeof TaskUsage>;

export const TaskDetailResponse = z.object({
  task: TaskDetail,
  versions: z.array(TaskVersionSummary).describe('Newest first.'),
  usage: TaskUsage,
});
export type TaskDetailResponse = z.infer<typeof TaskDetailResponse>;

export const TaskVersionResponse = z.object({ version: TaskVersionRecord });

export const TaskTestedRequest = z.object({ version: TaskVersion });

export const TaskImportRequest = z.object({
  yaml: z.string().min(1).max(900_000),
  /** Only report what would happen. */
  dryRun: z.boolean().default(false),
});
export type TaskImportRequest = z.input<typeof TaskImportRequest>;

export const TaskImportOutcome = z.enum(['new_task', 'new_version', 'unchanged']);
export type TaskImportOutcome = z.infer<typeof TaskImportOutcome>;

export const TaskImportResponse = z.object({
  tasks: z.array(
    z.object({
      id: TaskId,
      title: z.string(),
      outcome: TaskImportOutcome,
      revision: TaskRevision.nullable().describe('Revision after the import; empty in a dry run.'),
    }),
  ),
  taskSet: z
    .object({
      id: Id.nullable().describe('Empty in a dry run.'),
      slug: Slug.nullable().describe('Empty in a dry run.'),
      title: z.string(),
    })
    .nullable(),
});
export type TaskImportResponse = z.infer<typeof TaskImportResponse>;
