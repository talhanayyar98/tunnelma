import { z } from 'zod';

import { Id } from '../ids';
import { TaskId, TaskVersion } from '../tasks';

export const SessionStartPayload = z.object({
  sessionIndex: z
    .number()
    .int()
    .min(1)
    .describe('Session number for this participant: 1 for the first.'),
  taskIds: z.array(TaskId).describe('Tasks of the session, in order.'),
});

export const SessionEndPayload = z.object({
  reason: z
    .enum(['finished', 'left'])
    .describe('finished: all tasks passed. left: the participant ended the session before that.'),
});

export const TaskOpenPayload = z.object({
  taskId: TaskId.describe('Task now on screen.'),
  taskVersion: TaskVersion,
  position: z.number().int().min(1).describe('Position of the task in the session, from 1.'),
  total: z.number().int().min(1).describe('Number of tasks in the session.'),
  by: Id.optional().describe(
    'Group sessions: the member who moved the group to this task; empty for solo sessions.',
  ),
});
