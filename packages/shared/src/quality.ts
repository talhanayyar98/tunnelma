import { z } from 'zod';

import { GroupState } from './groups';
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
  /** Share of the time with the tasks on screen that a recorded signal's windows should cover. */
  minSignalCoverage: 0.9,
} as const;

export const QualityFlag = z.enum([
  'events_lost',
  'events_rejected',
  'long_silence',
  'unstable_clock',
  'late_uploads',
  'no_clock_sync',
  'consent_withdrawn',
  'started_alone',
  'signals_missing',
]);
export type QualityFlag = z.infer<typeof QualityFlag>;

const ms = z.number().min(0);

/** How well one lab signal was recorded in a session. */
export const SignalCoverage = z.object({
  windows: z.number().int().min(0).describe('Windows received.'),
  coverage: z
    .number()
    .min(0)
    .max(1)
    .nullable()
    .describe('Share of the time with the tasks on screen that the windows cover.'),
  faceShare: z
    .number()
    .min(0)
    .max(1)
    .nullable()
    .describe('Webcam only: share of the analysed frames with a face; empty without frames.'),
});
export type SignalCoverage = z.infer<typeof SignalCoverage>;

/** Data quality of one session, computed from its events. */
export const SessionQuality = z.object({
  sessionId: Id,
  participantCode: z.string(),
  index: z.number().int().min(1),
  attempt: z.number().int().min(1),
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
  apartMs: ms
    .nullable()
    .describe('Group work: time without a live connection to the group; empty for solo sessions.'),
  clockOffsetMs: z.number().nullable().describe('Median clock offset; empty without clock sync.'),
  clockSpreadMs: ms.nullable(),
  uploadDelayMedianMs: ms.nullable(),
  uploadDelayMaxMs: ms.nullable(),
  checkinsShown: z.number().int().min(0),
  checkinsAnswered: z.number().int().min(0),
  signals: z
    .object({ face: SignalCoverage.nullable(), mouse: SignalCoverage.nullable() })
    .describe(
      'How well each lab signal was recorded; empty for a signal the session does not record.',
    ),
  consent: z.enum(['given', 'withdrawn']),
  flags: z.array(QualityFlag),
});
export type SessionQuality = z.infer<typeof SessionQuality>;

/** A session that is running now, for the "active now" panel. */
export const LiveSession = z.object({
  sessionId: Id,
  participantCode: z.string(),
  index: z.number().int().min(1),
  attempt: z.number().int().min(1),
  startedAt: IsoDateTime,
  lastSeenAt: IsoDateTime,
  eventsLastMinute: z.number().int().min(0),
  groupState: GroupState.nullable(),
  /** The group's code once the session is in a group. */
  groupCode: z.string().nullable(),
});
export type LiveSession = z.infer<typeof LiveSession>;

export const QualityResponse = z.object({
  sessions: z.array(SessionQuality),
  live: z.array(LiveSession),
});
export type QualityResponse = z.infer<typeof QualityResponse>;

/** Answer of `GET /studies/:id/live`, which the "active now" panel asks every few seconds. */
export const LiveResponse = z.object({ live: z.array(LiveSession) });
export type LiveResponse = z.infer<typeof LiveResponse>;

/** What the quality measures need of one stored event. */
export interface QualityEvent {
  type: string;
  clientMono: number;
  /** Device time of the event (clientTs), in ms. */
  clientMs: number;
  /** When the server stored it (serverTs), in ms. */
  serverMs: number;
  source: 'client' | 'server';
  pageLoadId?: string | undefined;
  seq?: number | undefined;
  clockOffsetMs?: number | undefined;
  /** page.state and group.presence: the state. */
  state?: string | undefined;
  /** clock.sync: the round's offset estimate. */
  estimateMs?: number | undefined;
  /** checkin.response: answered, dismissed or expired. */
  outcome?: string | undefined;
  /** signal.face and signal.mouse: the window's length. */
  windowMs?: number | undefined;
  /** signal.face: frames analysed, and the share with a face. */
  frames?: number | undefined;
  faceShare?: number | undefined;
}

export interface QualitySession {
  sessionId: string;
  participantCode: string;
  index: number;
  attempt: number;
  status: 'active' | 'ended';
  rejectedEvents: number;
  consentWithdrawn: boolean;
  /** Group conditions only: whether the session was worked in a group, or alone. */
  groupState: GroupState | null;
  /**
   * The lab signals the session should record (the study's and the participant's choice). Without
   * it, a signal counts as recorded if any of its windows arrived.
   */
  signals?: { face: boolean; mouse: boolean };
}

const SIGNAL_TYPES = { face: 'signal.face', mouse: 'signal.mouse' } as const;

/**
 * Coverage of one signal: its windows logged once the first task was on screen, against the time
 * from then to the last event. Null if the session does not record the signal.
 */
function signalCoverage(
  kind: keyof typeof SIGNAL_TYPES,
  events: readonly QualityEvent[],
  recorded: boolean | undefined,
): SignalCoverage | null {
  const all = events.filter((e) => e.type === SIGNAL_TYPES[kind]);
  if (!(recorded ?? all.length > 0)) return null;
  const from = events.find((e) => e.type === 'task.open')?.clientMono;
  const end = events.at(-1)?.clientMono;
  const windows = from === undefined ? [] : all.filter((e) => e.clientMono > from);
  const span = from === undefined || end === undefined ? 0 : end - from;
  const covered = windows.reduce((sum, e) => sum + (e.windowMs ?? 0), 0);
  const frames = windows.reduce((sum, e) => sum + (e.frames ?? 0), 0);
  const withFace = windows.reduce((sum, e) => sum + (e.frames ?? 0) * (e.faceShare ?? 0), 0);
  const round = (n: number): number => Math.round(n * 10_000) / 10_000;
  return {
    windows: windows.length,
    coverage: span > 0 ? round(Math.min(1, covered / span)) : null,
    faceShare: kind === 'face' && frames > 0 ? round(withFace / frames) : null,
  };
}

/** States that end a hidden period, and those that start one. */
const SHOWN = new Set(['visible', 'pageshow', 'resume']);
const HIDDEN = new Set(['hidden', 'pagehide', 'freeze']);

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] ?? 0)
    : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

/**
 * The data quality of one session, from its events in clientMono order. Events lost at the very
 * end of a page load can't be seen: only gaps in the numbering are counted.
 */
export function sessionQuality(
  session: QualitySession,
  events: readonly QualityEvent[],
): SessionQuality {
  const lastSeq = new Map<string, number>();
  let numbered = 0;
  let hiddenMs = 0;
  let offlineMs = 0;
  let longestSilenceMs = 0;
  let hiddenSince: number | null = null;
  let offlineSince: number | null = null;
  let pageLoad: string | undefined;
  const estimates: number[] = [];
  const delays: number[] = [];
  let checkinsShown = 0;
  let checkinsAnswered = 0;
  let apartMs = 0;
  let apartSince: number | null = null;

  let prev: QualityEvent | undefined;
  for (const e of events) {
    const newLoad =
      e.pageLoadId !== undefined && pageLoad !== undefined && e.pageLoadId !== pageLoad;
    if (prev) {
      const gap = e.clientMono - prev.clientMono;
      // Between page loads the page was gone (a reload, or closed and opened again): that counts
      // as hidden, not as silence.
      if (newLoad) {
        if (hiddenSince === null) hiddenMs += gap;
      } else if (hiddenSince === null && offlineSince === null) {
        longestSilenceMs = Math.max(longestSilenceMs, gap);
      }
    }
    if (newLoad) {
      if (hiddenSince !== null) hiddenMs += e.clientMono - hiddenSince;
      if (offlineSince !== null) offlineMs += e.clientMono - offlineSince;
      hiddenSince = null;
      offlineSince = null;
    }
    if (e.pageLoadId !== undefined) pageLoad = e.pageLoadId;

    if (e.pageLoadId !== undefined && e.seq !== undefined) {
      numbered += 1;
      lastSeq.set(e.pageLoadId, Math.max(lastSeq.get(e.pageLoadId) ?? 0, e.seq));
    }
    if (e.source === 'client') {
      delays.push(Math.max(0, e.serverMs - (e.clientMs + (e.clockOffsetMs ?? 0))));
    }
    if (e.type === 'page.state') {
      const state = e.state ?? '';
      if (HIDDEN.has(state)) hiddenSince ??= e.clientMono;
      else if (SHOWN.has(state) && hiddenSince !== null) {
        hiddenMs += e.clientMono - hiddenSince;
        hiddenSince = null;
      }
      if (state === 'offline') offlineSince ??= e.clientMono;
      else if (state === 'online' && offlineSince !== null) {
        offlineMs += e.clientMono - offlineSince;
        offlineSince = null;
      }
    } else if (e.type === 'group.presence') {
      if (e.state === 'offline') apartSince ??= e.clientMono;
      else if (e.state === 'online' && apartSince !== null) {
        apartMs += e.clientMono - apartSince;
        apartSince = null;
      }
    } else if (e.type === 'clock.sync' && e.estimateMs !== undefined) {
      estimates.push(e.estimateMs);
    } else if (e.type === 'checkin.shown') {
      checkinsShown += 1;
    } else if (e.type === 'checkin.response' && e.outcome === 'answered') {
      checkinsAnswered += 1;
    }
    prev = e;
  }
  const end = events.at(-1)?.clientMono ?? 0;
  if (hiddenSince !== null) hiddenMs += end - hiddenSince;
  if (offlineSince !== null) offlineMs += end - offlineSince;
  if (apartSince !== null) apartMs += end - apartSince;

  const expected = lastSeq.size > 0 ? [...lastSeq.values()].reduce((a, b) => a + b, 0) : null;
  const coverage = expected ? Math.min(1, numbered / expected) : null;
  const clockOffsetMs = median(estimates);
  const clockSpreadMs =
    estimates.length > 0 ? Math.max(...estimates) - Math.min(...estimates) : null;
  const uploadDelayMaxMs = delays.length > 0 ? Math.max(...delays) : null;
  const ended = session.status === 'ended';
  const signals = {
    face: signalCoverage('face', events, session.signals?.face),
    mouse: signalCoverage('mouse', events, session.signals?.mouse),
  };

  const flags: QualityFlag[] = [];
  if (ended && coverage !== null && coverage < QUALITY_LIMITS.minCoverage)
    flags.push('events_lost');
  if (session.rejectedEvents > 0) flags.push('events_rejected');
  if (longestSilenceMs > QUALITY_LIMITS.maxSilenceMs) flags.push('long_silence');
  if (clockSpreadMs !== null && clockSpreadMs > QUALITY_LIMITS.maxClockSpreadMs) {
    flags.push('unstable_clock');
  }
  if (uploadDelayMaxMs !== null && uploadDelayMaxMs > QUALITY_LIMITS.maxUploadDelayMs) {
    flags.push('late_uploads');
  }
  if (ended && events.length > 0 && estimates.length === 0) flags.push('no_clock_sync');
  if (session.consentWithdrawn) flags.push('consent_withdrawn');
  if (session.groupState === 'alone') flags.push('started_alone');
  const short = (c: SignalCoverage | null): boolean =>
    c !== null && (c.coverage ?? 0) < QUALITY_LIMITS.minSignalCoverage;
  if (ended && (short(signals.face) || short(signals.mouse))) flags.push('signals_missing');

  return {
    sessionId: session.sessionId,
    participantCode: session.participantCode,
    index: session.index,
    attempt: session.attempt,
    status: session.status,
    received: events.length,
    expected,
    coverage: coverage === null ? null : Math.round(coverage * 10_000) / 10_000,
    rejected: session.rejectedEvents,
    pageLoads: new Set(events.flatMap((e) => (e.pageLoadId ? [e.pageLoadId] : []))).size,
    longestSilenceMs,
    hiddenMs,
    offlineMs,
    apartMs: session.groupState === 'grouped' ? apartMs : null,
    clockOffsetMs: clockOffsetMs === null ? null : Math.round(clockOffsetMs),
    clockSpreadMs: clockSpreadMs === null ? null : Math.round(clockSpreadMs),
    uploadDelayMedianMs: median(delays),
    uploadDelayMaxMs,
    checkinsShown,
    checkinsAnswered,
    signals,
    consent: session.consentWithdrawn ? 'withdrawn' : 'given',
    flags,
  };
}
