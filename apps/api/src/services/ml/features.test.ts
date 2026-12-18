import { COURSE_FEATURES } from '@tunnelma/shared';
import { describe, expect, it } from 'vitest';

import type { FeatureEvent } from './features';
import { courseFeatures, featureRow, minuteOf } from './features';

const MIN = 60_000;
type Input = Parameters<typeof courseFeatures>[0][number];

const open = (at: number, taskId = 'py-loops'): FeatureEvent => ({
  type: 'task.open',
  clientMono: at,
  payload: { taskId },
});
const edit = (at: number, taskId = 'py-loops'): FeatureEvent => ({
  type: 'code.edit',
  clientMono: at,
  payload: { taskId },
});
/** A run and its test result a moment later; status error or timeout has no result. */
function run(
  at: number,
  passed: number,
  total = 4,
  status: 'ok' | 'error' | 'timeout' = 'ok',
  taskId = 'py-loops',
): FeatureEvent[] {
  const runId = `run-${String(at)}`;
  const events: FeatureEvent[] = [
    { type: 'code.run', clientMono: at, payload: { taskId, runId, status } },
  ];
  if (status === 'ok') {
    events.push({ type: 'test.result', clientMono: at + 40, payload: { runId, passed, total } });
  }
  return events;
}
const page = (at: number, state: 'visible' | 'hidden'): FeatureEvent => ({
  type: 'page.state',
  clientMono: at,
  payload: { state },
});
const answer = (
  at: number,
  itemId: string,
  outcome: 'answered' | 'dismissed' = 'answered',
): FeatureEvent => ({
  type: 'checkin.response',
  clientMono: at,
  payload: { checkinId: `checkin-${String(at)}`, outcome, itemId },
});
const hint = (at: number, outcome: 'delivered' | 'cooldown' = 'delivered'): FeatureEvent => ({
  type: 'support.trigger',
  clientMono: at,
  payload: { taskId: 'py-loops', outcome },
});

describe('courseFeatures', () => {
  it('is empty before any task is opened', () => {
    expect(courseFeatures([page(0, 'visible')], 5 * MIN)).toBeNull();
    expect(courseFeatures([open(2 * MIN)], 2 * MIN)).toBeNull();
  });

  it('describes the task on screen from its runs, edits, visibility, hints and check-ins', () => {
    const events = [
      page(0, 'visible'),
      open(0, 'py-variables'),
      ...run(30_000, 4, 4, 'ok', 'py-variables'),
      open(1 * MIN + 5_000),
      edit(1 * MIN + 10_000),
      ...run(2 * MIN + 1_000, 0, 4, 'error'),
      ...run(3 * MIN + 2_000, 2),
      answer(3 * MIN + 20_000, 'confused'),
      page(4 * MIN + 10_000, 'hidden'),
      page(5 * MIN + 30_000, 'visible'),
      edit(6 * MIN + 2_000),
      ...run(6 * MIN + 40_000, 1),
      hint(6 * MIN + 41_000),
      hint(6 * MIN + 42_000, 'cooldown'),
    ];
    const result = courseFeatures(events, 9 * MIN + 30_000);
    expect(result?.taskId).toBe('py-loops');
    expect(result?.features).toEqual({
      minutesOnTask: 8,
      runs5m: 1,
      failedRuns5m: 1,
      errorRuns5m: 0,
      failedRunsInARow: 3,
      lastPassShare: 0.25,
      bestPassShare: 0.5,
      minutesSinceRun: 3,
      idleMinutesAfterFail: 3,
      editMinutes5m: 1,
      hiddenMinutes5m: 1,
      hintsOnTask: 1,
      checkinEngaged: 0,
      checkinConfused: 1,
      checkinFrustrated: 0,
      checkinBored: 0,
      checkinCurious: 0,
      checkinNeutral: 0,
    });
  });

  it('counts runs, errors and failures of the last five minutes on this task only', () => {
    const events = [
      open(0),
      ...run(10_000, 0, 4, 'error'),
      ...run(4 * MIN, 0, 4, 'error'),
      ...run(5 * MIN, 0, 0, 'timeout'),
      ...run(6 * MIN, 4),
      ...run(6 * MIN + 1, 0, 4, 'error', 'py-strings'),
    ];
    const { features } = courseFeatures(events, 8 * MIN) ?? {};
    expect(features).toMatchObject({
      runs5m: 3,
      failedRuns5m: 2,
      errorRuns5m: 1,
      failedRunsInARow: 0,
      lastPassShare: 1,
      bestPassShare: 1,
      idleMinutesAfterFail: 0,
    });
  });

  it('uses only events before the moment, and leaves out runs still waiting for their result', () => {
    const events = [open(0), ...run(1 * MIN, 1), ...run(2 * MIN, 3)];
    const atResult = 2 * MIN + 40;
    expect(courseFeatures(events, atResult)?.features).toMatchObject({
      runs5m: 1,
      lastPassShare: 0.25,
    });
    expect(courseFeatures(events, atResult + 1)?.features).toMatchObject({
      runs5m: 2,
      lastPassShare: 0.75,
    });
  });

  it('counts time since a run, or since opening, and idleness after a failure, up to 10', () => {
    expect(courseFeatures([open(0)], 3 * MIN + 59_000)?.features.minutesSinceRun).toBe(3);
    const events = [open(0), ...run(30_000, 0), edit(2 * MIN), edit(2 * MIN + 30_000)];
    expect(courseFeatures(events, 30 * MIN)?.features).toMatchObject({
      minutesSinceRun: 10,
      idleMinutesAfterFail: 10,
    });
    expect(courseFeatures(events, 2 * MIN + 59_000)?.features.idleMinutesAfterFail).toBe(0);
    expect(courseFeatures(events, 3 * MIN)?.features.idleMinutesAfterFail).toBe(1);
  });

  it('counts the minutes with a hidden tab, also while it is still hidden', () => {
    const events = [
      open(0),
      page(30_000, 'hidden'),
      page(90_000, 'visible'),
      page(7 * MIN, 'hidden'),
    ];
    // Minutes 4–8 are in the window: hidden in minutes 7 and 8.
    expect(courseFeatures(events, 8 * MIN + 1)?.features.hiddenMinutes5m).toBe(2);
    // Minutes 0–4: hidden in minutes 0 and 1.
    expect(courseFeatures(events, 4 * MIN)?.features.hiddenMinutes5m).toBe(2);
  });

  it('takes the last answered check-in of the last 15 minutes', () => {
    const events = [open(0), answer(1 * MIN, 'frustrated'), answer(2 * MIN, 'bored', 'dismissed')];
    expect(courseFeatures(events, 15 * MIN)?.features).toMatchObject({
      checkinFrustrated: 1,
      checkinBored: 0,
    });
    expect(courseFeatures(events, 16 * MIN)?.features.checkinFrustrated).toBe(0);
    const custom = [open(0), answer(1 * MIN, 'sleepy')];
    const values = courseFeatures(custom, 2 * MIN)?.features ?? {};
    expect(Object.entries(values).filter(([k, v]) => k.startsWith('checkin') && v !== 0)).toEqual(
      [],
    );
  });

  it('gives every course feature, in order, for a table row', () => {
    const { features } = courseFeatures([open(0)], MIN) ?? {};
    expect(features && Object.keys(features).sort()).toEqual([...COURSE_FEATURES].sort());
    expect(features && featureRow(features)).toHaveLength(COURSE_FEATURES.length);
  });
});

/** A small seeded random generator (mulberry32), so failures can be replayed. */
function randomFrom(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** A random session of about 40 minutes over two tasks. */
function randomSession(random: () => number): Input[] {
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
  const events: Input[] = [page(0, 'visible'), open(0)];
  let at = 0;
  let hidden = false;
  let taskId = 'py-loops';
  while (at < 40 * MIN) {
    at += Math.floor(random() * 20_000) + 500;
    const roll = random();
    if (roll < 0.5) events.push(edit(at, taskId));
    else if (roll < 0.65) {
      const total = pick([0, 3, 4]);
      const status = pick(['ok', 'ok', 'ok', 'error', 'timeout'] as const);
      events.push(...run(at, Math.floor(random() * (total + 1)), total, status, taskId));
    } else if (roll < 0.7) {
      taskId = pick(['py-loops', 'py-strings']);
      events.push(open(at, taskId));
    } else if (roll < 0.75) {
      hidden = !hidden;
      events.push(page(at, hidden ? 'hidden' : 'visible'));
    } else if (roll < 0.8) {
      events.push(
        answer(
          at,
          pick(['engaged', 'confused', 'frustrated', 'bored']),
          pick(['answered', 'dismissed']),
        ),
      );
    } else if (roll < 0.83) {
      const outcome = pick(['delivered', 'cooldown'] as const);
      events.push({ type: 'support.trigger', clientMono: at, payload: { taskId, outcome } });
    } else {
      events.push({ type: 'code.snapshot', clientMono: at });
    }
  }
  return events;
}

/** Signal windows every 5 s, as a lab study's browser would send them. */
function signals(random: () => number): Input[] {
  const events: Input[] = [];
  for (let at = 0; at < 40 * MIN; at += 5_000) {
    events.push({ type: 'signal.face', clientMono: at + Math.floor(random() * 5_000) });
    events.push({ type: 'signal.mouse', clientMono: at + Math.floor(random() * 5_000) });
  }
  return events;
}

/**
 * Moves every edit to a random moment within the same session minute. In the minute of `at`, an
 * edit stays on its side of `at`: whether it has happened yet is not a matter of timing.
 */
function shuffleEditsWithinMinutes(
  events: readonly Input[],
  at: number,
  random: () => number,
): Input[] {
  return events.map((e) => {
    if (e.type !== 'code.edit') return e;
    let from = minuteOf(e.clientMono) * MIN;
    let to = from + MIN;
    if (from === minuteOf(at) * MIN) [from, to] = e.clientMono < at ? [from, at] : [at, to];
    return { ...e, clientMono: from + Math.floor(random() * (to - from)) };
  });
}

// The guard (plan §3): the course features cannot depend on typing timing, the mouse or the face.
describe('courseFeatures cannot read typing timing or signals', () => {
  const moments = (random: () => number): number[] =>
    Array.from({ length: 12 }, () => Math.floor(random() * 42 * MIN));

  it.each([1, 2, 3, 4, 5, 6, 7, 8])(
    'gives the same features with signal events added (seed %i)',
    (seed) => {
      const random = randomFrom(seed);
      const session = randomSession(random);
      const withSignals = [...session, ...signals(random)];
      for (const at of moments(random)) {
        expect(courseFeatures(withSignals, at)).toEqual(courseFeatures(session, at));
      }
    },
  );

  it.each([1, 2, 3, 4, 5, 6, 7, 8])(
    'gives the same features when edits move within their minute (seed %i)',
    (seed) => {
      const random = randomFrom(seed);
      const session = randomSession(random);
      for (const at of moments(random)) {
        const moved = shuffleEditsWithinMinutes(session, at, random);
        expect(courseFeatures(moved, at)).toEqual(courseFeatures(session, at));
      }
    },
  );
});
