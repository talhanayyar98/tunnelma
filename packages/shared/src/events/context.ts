import { z } from 'zod';

export const PageState = z.enum([
  'visible',
  'hidden',
  'focus',
  'blur',
  'online',
  'offline',
  'pagehide',
  'pageshow',
  'freeze',
  'resume',
]);
export type PageState = z.infer<typeof PageState>;

export const PageStatePayload = z.object({
  state: PageState.describe(
    'visible/hidden: tab shown or hidden. focus/blur: window focused or not. online/offline: network. pagehide/pageshow: leaving or returning to the page. freeze/resume: the browser paused the tab.',
  ),
});

export const ClockSyncPayload = z.object({
  readings: z
    .array(
      z.object({
        offsetMs: z
          .number()
          .meta({ description: 'Server time minus device time in one reading.', unit: 'ms' }),
        rttMs: z
          .number()
          .min(0)
          .meta({ description: 'Round-trip time of that reading.', unit: 'ms' }),
      }),
    )
    .min(1)
    .max(32)
    .describe('Raw readings of this sync round, so the offset can be recalculated later.'),
  estimateMs: z.number().meta({
    description:
      'Offset estimate after this round (from the fastest round trips); used as clockOffsetMs.',
    unit: 'ms',
  }),
});
