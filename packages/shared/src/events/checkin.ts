import { z } from 'zod';

import { Id, Slug } from '../ids';
import { TaskId } from '../tasks';

export const CheckinTrigger = z
  .enum(['timer', 'failed_runs', 'idle_after_error'])
  .describe(
    'timer: regular interval. failed_runs: several failed runs in a short time. idle_after_error: no editing for a while after a failed run.',
  );

export const CheckinShownPayload = z.object({
  checkinId: Id.describe('Id of this check-in; links it to its response.'),
  trigger: CheckinTrigger,
  reason: z
    .string()
    .max(300)
    .describe('Plain-language reason in the study’s language, such as "3 failed runs in 2 min".'),
  taskId: TaskId.optional().describe('Task on screen when the check-in appeared.'),
});

const sam = z.number().int().min(1).max(9);

export const CheckinResponsePayload = z.object({
  checkinId: Id.describe('Check-in this answers (see checkin.shown).'),
  outcome: z
    .enum(['answered', 'dismissed', 'expired'])
    .describe(
      'answered: an option was chosen. dismissed: closed without answer. expired: closed itself.',
    ),
  itemId: Slug.optional().describe('Chosen answer option; empty unless answered.'),
  valence: sam
    .optional()
    .describe(
      'Valence slider, 1 (unpleasant) to 9 (pleasant); empty if not shown, or not moved or clicked.',
    ),
  arousal: sam
    .optional()
    .describe(
      'Arousal slider, 1 (calm) to 9 (excited); empty if not shown, or not moved or clicked.',
    ),
  rtMs: z
    .number()
    .min(0)
    .meta({ description: 'Time from showing the card to the outcome.', unit: 'ms' }),
});
