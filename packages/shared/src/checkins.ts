import { z } from 'zod';

import { Slug } from './ids';

export const CheckinItem = z.object({
  id: Slug.describe('Stable id of the answer option, stored in check-in responses.'),
  label: z.string().min(1).max(60).describe('Text shown on the button.'),
});
export type CheckinItem = z.infer<typeof CheckinItem>;

/** How and when check-ins appear in a study. */
export const CheckinConfig = z.object({
  enabled: z.boolean().describe('Whether check-ins appear at all.'),
  prompt: z.string().min(1).max(120).describe('Question on the card.'),
  items: z
    .array(CheckinItem)
    .min(2)
    .max(12)
    .refine((items) => new Set(items.map((i) => i.id)).size === items.length, {
      error: 'Item ids must be unique.',
    })
    .describe('Answer options, one click each.'),
  sliders: z.boolean().describe('Also show valence and arousal sliders (1–9).'),
  intervalSec: z
    .number()
    .int()
    .min(30)
    .max(3600)
    .describe('Timer: seconds of task time between check-ins.'),
  jitterSec: z.number().int().min(0).max(600).describe('Timer: random spread added or subtracted.'),
  minGapSec: z
    .number()
    .int()
    .min(0)
    .max(3600)
    .describe('Minimum seconds between any two check-ins.'),
  expireSec: z
    .number()
    .int()
    .min(10)
    .max(600)
    .describe('An unanswered card closes after this many seconds.'),
  failedRuns: z.object({
    enabled: z.boolean(),
    count: z.number().int().min(2).max(20).describe('Failed runs needed…'),
    windowSec: z.number().int().min(10).max(3600).describe('…within this many seconds.'),
  }),
  idleAfterError: z.object({
    enabled: z.boolean(),
    idleSec: z
      .number()
      .int()
      .min(10)
      .max(3600)
      .describe('Seconds without editing after a failed run.'),
  }),
});
export type CheckinConfig = z.infer<typeof CheckinConfig>;

export const DEFAULT_CHECKIN_ITEMS: CheckinItem[] = [
  { id: 'engaged', label: 'Engaged / focused' },
  { id: 'confused', label: 'Confused' },
  { id: 'frustrated', label: 'Frustrated' },
  { id: 'bored', label: 'Bored' },
  { id: 'curious', label: 'Curious' },
  { id: 'neutral', label: 'Neutral' },
];

export const DEFAULT_CHECKIN_CONFIG: CheckinConfig = {
  enabled: true,
  prompt: 'How are you feeling right now?',
  items: DEFAULT_CHECKIN_ITEMS,
  sliders: false,
  intervalSec: 300,
  jitterSec: 30,
  minGapSec: 120,
  expireSec: 60,
  failedRuns: { enabled: true, count: 3, windowSec: 120 },
  idleAfterError: { enabled: true, idleSec: 90 },
};
