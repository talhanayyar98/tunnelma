import { z } from 'zod';

import { TaskId } from '../tasks';

/** No edit for this long counts as idle. */
export const IDLE_THRESHOLD_MS = 30_000;

export const EditorFocusPayload = z.object({
  taskId: TaskId,
  focused: z.boolean().describe('True when the editor gained focus, false when it lost it.'),
});

export const EditorIdlePayload = z.object({
  taskId: TaskId,
  state: z
    .enum(['start', 'end'])
    .describe(
      'start: 30 s passed without an edit. end: editing resumed, or the participant left the task.',
    ),
  idleMs: z.number().min(0).meta({
    description: 'At start: the threshold (30 000). At end: the whole idle time.',
    unit: 'ms',
  }),
});
