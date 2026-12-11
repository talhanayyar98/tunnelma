import { z } from 'zod';

import { Id, IsoDateTime } from './ids';

/** Thresholds beyond which a session is flagged in the data-quality view. */
export const QUALITY_LIMITS = {
  /** Share of expected events below which events were lost. */
  minCoverage: 0.99,
  /** A silence this long while the page was visible and online. */
  maxSilenceMs: 3 * 60_000,
  /** Clock readings that disagree by more than this. */
  maxClockSpreadMs: 1_000,
  /** Events that waited this long before reaching the server. */
  maxUploadDelayMs: 60_000,
} as const;

export const QualityFlag = z.enum([
  'events_lost',
  'events_rejected',
  'long_silence',
  'unstable_clock',
  'late_uploads',
  'no_clock_sync',
  'consent_withdrawn',
]);
export type QualityFlag = z.infer<typeof QualityFlag>;

const ms = z.number().min(0);

/** Data quality of one session, computed from its events. */
export const SessionQuality = z.object({
  sessionId: Id,
  participantCode: z.string(),
  index: z.number().int().min(1),
  status: z.enum(['active', 'ended']),
  received: z.number().int().min(0).describe('Events stored.'),
  expected: z
    .number()
    .int()
    .min(0)
    .nullable()
    .describe('Events the browser numbered (from seq); empty for sessions before schema 1.1.0.'),
  coverage: z.number().min(0).max(1).nullable().describe('Numbered events that arrived.'),
  rejected: z.number().int().min(0),
  pageLoads: z.number().int().min(0),
  longestSilenceMs: ms.describe('Longest time without events while visible and online.'),
  hiddenMs: ms,
  offlineMs: ms,
  clockOffsetMs: z.number().nullable().describe('Median clock offset; empty without clock sync.'),
  clockSpreadMs: ms.nullable(),
  uploadDelayMedianMs: ms.nullable(),
  uploadDelayMaxMs: ms.nullable(),
  checkinsShown: z.number().int().min(0),
  checkinsAnswered: z.number().int().min(0),
  consent: z.enum(['given', 'withdrawn']),
  flags: z.array(QualityFlag),
});
export type SessionQuality = z.infer<typeof SessionQuality>;

/** A session that is running now, for the "active now" panel. */
export const LiveSession = z.object({
  sessionId: Id,
  participantCode: z.string(),
  index: z.number().int().min(1),
  startedAt: IsoDateTime,
  lastSeenAt: IsoDateTime,
  eventsLastMinute: z.number().int().min(0),
});
export type LiveSession = z.infer<typeof LiveSession>;

export const QualityResponse = z.object({
  sessions: z.array(SessionQuality),
  live: z.array(LiveSession),
});
export type QualityResponse = z.infer<typeof QualityResponse>;
