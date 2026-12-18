/**
 * The course-mode features (packages/shared/src/ml.ts): what a course model knows about the task
 * on screen at one moment. Pure, so the API's estimates and the training data (the dataset script)
 * compute them the same way.
 *
 * Time is read on a grid of whole session minutes: an event counts by the minute it fell in, so no
 * timing finer than a minute reaches a model (the biometrics note, question 2). Edits count only
 * as "there was an edit in this minute": not how much was typed, nor when within the minute. Signal
 * events, keystroke timing and the mouse are never read.
 *
 * In a group, the work (task changes, edits, runs and test results) is the group's, and the rest
 * (check-in answers, the tab's visibility, hints) is the member's own; the caller passes the events
 * on one time axis.
 */
import type { CourseFeature, EventType, PayloadOf } from '@tunnelma/shared';
import {
  CHECKIN_FEATURE_MINUTES,
  COURSE_FEATURES,
  FEATURE_MINUTES_CAP,
  FEATURE_WINDOW_MINUTES,
} from '@tunnelma/shared';

interface Picked<T extends FeatureEventType, K extends keyof PayloadOf<T>> {
  type: T;
  clientMono: number;
  payload: Pick<PayloadOf<T>, K>;
}

/** The events the features read, with only the fields they use. */
export type FeatureEvent =
  | Picked<'task.open', 'taskId'>
  | Picked<'code.edit', 'taskId'>
  | Picked<'code.run', 'taskId' | 'runId' | 'status'>
  | Picked<'test.result', 'runId' | 'passed' | 'total'>
  | Picked<'page.state', 'state'>
  | Picked<'checkin.response', 'checkinId' | 'outcome' | 'itemId'>
  | Picked<'support.trigger', 'taskId' | 'outcome'>;

/** The group's work: in a group, read from every member's session. */
export const WORK_EVENT_TYPES = ['task.open', 'code.edit', 'code.run', 'test.result'] as const;
/** The participant's own: in a group, read from the member's session only. */
export const OWN_EVENT_TYPES = ['page.state', 'checkin.response', 'support.trigger'] as const;
export const FEATURE_EVENT_TYPES = [...WORK_EVENT_TYPES, ...OWN_EVENT_TYPES] as const;
export type FeatureEventType = (typeof FEATURE_EVENT_TYPES)[number];

/** Any other event: ignored. */
interface OtherEvent {
  type: Exclude<EventType, FeatureEventType>;
  clientMono: number;
}

export type CourseFeatures = Record<CourseFeature, number>;

export interface TaskFeatures {
  /** The task on screen. */
  taskId: string;
  features: CourseFeatures;
}

const MINUTE_MS = 60_000;
/** The whole session minute a time falls in. */
export const minuteOf = (ms: number): number => Math.floor(ms / MINUTE_MS);

interface Run {
  minute: number;
  status: PayloadOf<'code.run'>['status'];
  failed: boolean;
  /** Share of tests passed: 0 when the code did not run or had no tests. */
  passShare: number;
}

/**
 * The features of the task on screen just before `at` (session ms), from events before it; null
 * when no task has been opened. Runs still waiting for their test result are left out.
 */
export function courseFeatures(
  events: readonly (FeatureEvent | OtherEvent)[],
  at: number,
): TaskFeatures | null {
  const before = events
    .filter((e): e is FeatureEvent => e.clientMono < at && isFeatureEvent(e))
    .sort((a, b) => a.clientMono - b.clientMono);
  const open = before.findLast((e) => e.type === 'task.open');
  if (!open) return null;
  const taskId = open.payload.taskId;
  const now = minuteOf(at);
  const windowStart = now - FEATURE_WINDOW_MINUTES + 1;
  const inWindow = (minute: number): boolean => minute >= windowStart;

  const results = new Map<string, Pick<PayloadOf<'test.result'>, 'passed' | 'total'>>();
  for (const e of before) if (e.type === 'test.result') results.set(e.payload.runId, e.payload);
  const runs: Run[] = before.flatMap((e) => {
    if (e.type !== 'code.run' || e.payload.taskId !== taskId) return [];
    const result = results.get(e.payload.runId);
    if (e.payload.status === 'ok' && !result) return [];
    const passShare = result && result.total > 0 ? result.passed / result.total : 0;
    const failed = e.payload.status !== 'ok' || passShare < 1;
    return [{ minute: minuteOf(e.clientMono), status: e.payload.status, failed, passShare }];
  });
  const recent = runs.filter((r) => inWindow(r.minute));
  const last = runs.at(-1);
  let inARow = 0;
  for (const run of runs.toReversed()) {
    if (!run.failed) break;
    inARow += 1;
  }

  const editMinutes = new Set(
    before.flatMap((e) =>
      e.type === 'code.edit' && e.payload.taskId === taskId ? [minuteOf(e.clientMono)] : [],
    ),
  );
  let idleAfterFail = 0;
  if (last?.failed) {
    const lastActive = Math.max(last.minute, ...[...editMinutes].filter((m) => m >= last.minute));
    idleAfterFail = Math.min(FEATURE_MINUTES_CAP, now - lastActive);
  }

  const answer = before.findLast(
    (e) =>
      e.type === 'checkin.response' &&
      e.payload.outcome === 'answered' &&
      minuteOf(e.clientMono) > now - CHECKIN_FEATURE_MINUTES,
  );
  const answered = answer?.type === 'checkin.response' ? answer.payload.itemId : undefined;

  const features: CourseFeatures = {
    minutesOnTask: now - minuteOf(open.clientMono),
    runs5m: recent.length,
    failedRuns5m: recent.filter((r) => r.failed).length,
    errorRuns5m: recent.filter((r) => r.status === 'error').length,
    failedRunsInARow: inARow,
    lastPassShare: last?.passShare ?? 0,
    bestPassShare: Math.max(0, ...runs.map((r) => r.passShare)),
    minutesSinceRun: Math.min(
      FEATURE_MINUTES_CAP,
      now - (last?.minute ?? minuteOf(open.clientMono)),
    ),
    idleMinutesAfterFail: idleAfterFail,
    editMinutes5m: [...editMinutes].filter(inWindow).length,
    hiddenMinutes5m: hiddenMinutes(before, windowStart, now, at),
    hintsOnTask: before.filter(
      (e) =>
        e.type === 'support.trigger' &&
        e.payload.taskId === taskId &&
        e.payload.outcome === 'delivered',
    ).length,
    checkinEngaged: answered === 'engaged' ? 1 : 0,
    checkinConfused: answered === 'confused' ? 1 : 0,
    checkinFrustrated: answered === 'frustrated' ? 1 : 0,
    checkinBored: answered === 'bored' ? 1 : 0,
    checkinCurious: answered === 'curious' ? 1 : 0,
    checkinNeutral: answered === 'neutral' ? 1 : 0,
  };
  return { taskId, features };
}

function isFeatureEvent(e: FeatureEvent | OtherEvent): e is FeatureEvent {
  return (FEATURE_EVENT_TYPES as readonly string[]).includes(e.type);
}

/** Minutes from `first` to `last` in which the tab was hidden at any moment before `at`. */
function hiddenMinutes(
  events: readonly FeatureEvent[],
  first: number,
  last: number,
  at: number,
): number {
  const minutes = new Set<number>();
  let hiddenSince: number | null = null;
  const mark = (from: number, to: number): void => {
    for (let m = Math.max(first, minuteOf(from)); m <= Math.min(last, minuteOf(to)); m++) {
      minutes.add(m);
    }
  };
  for (const e of events) {
    if (e.type !== 'page.state') continue;
    if (e.payload.state === 'hidden' && hiddenSince === null) hiddenSince = e.clientMono;
    if (e.payload.state === 'visible' && hiddenSince !== null) {
      mark(hiddenSince, e.clientMono);
      hiddenSince = null;
    }
  }
  if (hiddenSince !== null) mark(hiddenSince, at);
  return minutes.size;
}

/** The features in the order of COURSE_FEATURES, for a table row. */
export function featureRow(features: CourseFeatures): number[] {
  return COURSE_FEATURES.map((name) => features[name]);
}

/** Events of another group member, and how much later their session started (ms). */
export interface MemberEvents<E> {
  events: readonly E[];
  startedLaterMs: number;
}

/**
 * The events the features read for one participant: all of their own, and in a group the other
 * members' work, moved onto the participant's time axis. The group's work is everyone's runs and
 * edits on the shared code; check-ins, visibility and hints stay each member's own.
 */
export function withGroupWork<E extends { type: string; clientMono: number }>(
  own: readonly E[],
  others: readonly MemberEvents<E>[],
): E[] {
  const work: readonly string[] = WORK_EVENT_TYPES;
  return [
    ...own,
    ...others.flatMap((member) =>
      member.events
        .filter((e) => work.includes(e.type))
        .map((e) => ({ ...e, clientMono: e.clientMono + member.startedLaterMs })),
    ),
  ];
}
