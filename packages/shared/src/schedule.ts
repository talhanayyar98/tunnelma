import { z } from 'zod';

import { Id, IsoDateTime } from './ids';
import { TaskId, TaskVersion } from './tasks';

export const ScheduledTask = z.object({ id: TaskId, version: TaskVersion });
export type ScheduledTask = z.infer<typeof ScheduledTask>;

/** One session of a study's schedule. Every condition gets the same sessions and tasks. */
export const ScheduledSession = z.object({
  title: z.string().trim().min(1).max(100).describe('Session title, such as "Week 1".'),
  taskSetId: Id.nullable().describe('Task set of the session; empty until one is chosen.'),
  opensAt: IsoDateTime.nullable().describe(
    'The session cannot start before this time; empty for no date.',
  ),
  minGapHours: z.number().int().min(1).max(8_760).nullable().meta({
    description:
      'Hours that must pass after the participant’s previous session ended; empty for none.',
    unit: 'h',
  }),
  tasks: z
    .array(ScheduledTask)
    .max(50)
    .describe('Exact task versions of the session, fixed when the study opens; empty before.'),
});
export type ScheduledSession = z.infer<typeof ScheduledSession>;

/** A scheduled session as researchers edit it; the server fixes the task versions. */
export const ScheduledSessionInput = ScheduledSession.omit({ tasks: true });
export type ScheduledSessionInput = z.infer<typeof ScheduledSessionInput>;

export const Schedule = z.array(ScheduledSession).min(1).max(20);
export const ScheduleInput = z.array(ScheduledSessionInput).min(1).max(20);

/** One row of `schedule.csv`: a task of a scheduled session. */
export const ScheduleRow = z.object({
  session: z.number().int().min(1).describe('Scheduled session number, from 1.'),
  title: z.string().describe('Session title.'),
  taskSetId: Id.nullable().describe('Task set the session used.'),
  position: z.number().int().min(1).describe('Position of the task in the session, from 1.'),
  taskId: TaskId.describe('Task.'),
  taskVersion: TaskVersion,
});
export type ScheduleRow = z.infer<typeof ScheduleRow>;
