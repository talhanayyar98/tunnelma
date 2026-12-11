import { z } from 'zod';

import { Slug } from './ids';

export const TaskId = Slug.describe('Task id, such as py-loops.');
export type TaskId = z.infer<typeof TaskId>;

/** First 12 hex characters of the SHA-256 of a task's content: changes whenever the task does. */
export const TaskVersion = z
  .string()
  .regex(/^[0-9a-f]{12}$/)
  .describe('Version of the task: a hash of its content, so any change gives a new version.');

export const TaskDifficulty = z.enum(['easy', 'medium', 'hard']);

/** A task as the browser receives it. The reference solution never leaves the server. */
export const Task = z.object({
  id: TaskId,
  version: TaskVersion,
  title: z.string().min(1).max(120).describe('Task title.'),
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
});
export type Task = z.infer<typeof Task>;

/** A task without its content, for lists and exports. */
export const TaskSummary = Task.pick({
  id: true,
  version: true,
  title: true,
  language: true,
  difficulty: true,
  tags: true,
});
export type TaskSummary = z.infer<typeof TaskSummary>;
