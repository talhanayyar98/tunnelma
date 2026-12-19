import { z } from 'zod';

import { Slug } from './ids';
import { formatSeconds } from './language';
import type { StudyLanguage } from './language';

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

/**
 * The default question and answer labels in each language. The answer ids stay the same, so
 * answers can be compared across languages.
 */
export const CHECKIN_WORDING: Record<
  StudyLanguage,
  { prompt: string; labels: Record<string, string> }
> = {
  en: {
    prompt: DEFAULT_CHECKIN_CONFIG.prompt,
    labels: Object.fromEntries(DEFAULT_CHECKIN_ITEMS.map((item) => [item.id, item.label])),
  },
  fi: {
    prompt: 'Miltä sinusta tuntuu juuri nyt?',
    labels: {
      engaged: 'Keskittynyt / uppoutunut',
      confused: 'Hämmentynyt',
      frustrated: 'Turhautunut',
      bored: 'Pitkästynyt',
      curious: 'Utelias',
      neutral: 'Neutraali',
    },
  },
};

/** The default check-ins, worded in the language participants will see. */
export function defaultCheckinConfig(language: StudyLanguage): CheckinConfig {
  const wording = CHECKIN_WORDING[language];
  return {
    ...DEFAULT_CHECKIN_CONFIG,
    prompt: wording.prompt,
    items: DEFAULT_CHECKIN_ITEMS.map((item) => ({
      id: item.id,
      label: wording.labels[item.id] ?? item.label,
    })),
  };
}

/**
 * Check-ins reworded for another language: the question and the answers that still have the
 * default wording of `from` take that of `to`; ones the researcher wrote stay as they are.
 */
export function rewordCheckins(
  config: CheckinConfig,
  from: StudyLanguage,
  to: StudyLanguage,
): CheckinConfig {
  const before = CHECKIN_WORDING[from];
  const after = CHECKIN_WORDING[to];
  return {
    ...config,
    prompt: config.prompt === before.prompt ? after.prompt : config.prompt,
    items: config.items.map((item) =>
      item.label === before.labels[item.id]
        ? { ...item, label: after.labels[item.id] ?? item.label }
        : item,
    ),
  };
}

/** Why a check-in appeared, in plain language: shown on the card as "Why now" and logged with it. */
export function checkinReason(
  trigger: 'timer' | 'failed_runs' | 'idle_after_error',
  config: Pick<CheckinConfig, 'intervalSec' | 'failedRuns' | 'idleAfterError'>,
  language: StudyLanguage = 'en',
): string {
  const fi = language === 'fi';
  switch (trigger) {
    case 'timer': {
      const every = formatSeconds(config.intervalSec);
      return fi
        ? `Säännöllinen pikakysely, noin ${every} välein tehtävien parissa`
        : `Regular check-in, about every ${every} of task time`;
    }
    case 'failed_runs':
      return failedRunsReason(config.failedRuns.count, config.failedRuns.windowSec, language);
    case 'idle_after_error':
      return idleAfterErrorReason(config.idleAfterError.idleSec, language);
  }
}

/** "3 failed runs in 2 min": a check-in or a support rule. */
export function failedRunsReason(
  count: number,
  windowSec: number,
  language: StudyLanguage = 'en',
): string {
  return language === 'fi'
    ? `${String(count)} epäonnistunutta suoritusta ${formatSeconds(windowSec)} sisällä`
    : `${String(count)} failed runs in ${formatSeconds(windowSec)}`;
}

/** "No editing for 90 s after a failed run": a check-in or a support rule. */
export function idleAfterErrorReason(idleSec: number, language: StudyLanguage = 'en'): string {
  return language === 'fi'
    ? `Ei muokkauksia ${formatSeconds(idleSec)} aikana epäonnistuneen suorituksen jälkeen`
    : `No editing for ${formatSeconds(idleSec)} after a failed run`;
}
