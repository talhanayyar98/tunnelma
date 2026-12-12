import type { EventType, PayloadOf, StoredEvent } from '@tunnelma/shared';
import { EVENT_TYPES } from '@tunnelma/shared';
import { sampleEvent, sampleIds } from '@tunnelma/shared/testing';
import { describe, expect, it } from 'vitest';

import { barPath, clock, duration, roundStep } from './draw';
import { summarize, timelineOf } from './lanes';

const ids = sampleIds();
const RUN = '01a264e3-365f-76ec-99ce-373b016bbf75';

function at<T extends EventType>(t: number, type: T, payload: PayloadOf<T>): StoredEvent {
  const base = sampleEvent(type, ids, t);
  return {
    ...base,
    payload,
    serverTs: '2026-12-11T10:00:00.000Z',
    source: 'client',
    synthetic: false,
  };
}

describe('timelineOf', () => {
  it('turns runs, check-ins and tasks into markers', () => {
    const data = timelineOf([
      at(9_000, 'test.result', { taskId: 'py-a', runId: RUN, passed: 2, total: 3, tests: [] }),
      at(8_000, 'code.run', {
        taskId: 'py-a',
        runId: RUN,
        docVersion: 1,
        status: 'ok',
        durationMs: 5,
        stdout: '',
        stdoutTruncated: false,
        stderr: '',
        stderrTruncated: false,
      }),
      at(1_000, 'task.open', {
        taskId: 'py-a',
        taskVersion: 'abcdef012345',
        position: 1,
        total: 2,
      }),
      at(20_000, 'checkin.shown', { checkinId: RUN, trigger: 'failed_runs', reason: 'x' }),
      at(21_000, 'checkin.response', {
        checkinId: RUN,
        outcome: 'answered',
        itemId: 'confused',
        rtMs: 1_000,
      }),
      at(30_000, 'questionnaire.response', {
        questionnaireId: RUN,
        version: 1,
        when: 'post',
        answers: [],
        durationMs: 5_000,
      }),
    ]);
    expect(data.durationMs).toBe(30_000);
    expect(data.tasks).toEqual([{ t: 1_000, kind: 'open', label: '1. py-a' }]);
    expect(data.runs).toEqual([{ t: 8_000, kind: 'failed', label: '2/3' }]);
    expect(data.checkins.map((m) => [m.kind, m.label])).toEqual([
      ['shown', 'failed runs'],
      ['answered', 'confused'],
      ['questionnaire', 'post-session questionnaire'],
    ]);
  });

  it('puts triggers, hints and ratings in the support lane', () => {
    const trigger = {
      triggerId: RUN,
      rule: 'failed_runs',
      reason: '3 failed runs in 2 min',
      taskId: 'py-a',
    } as const;
    const data = timelineOf([
      at(10_000, 'support.trigger', { ...trigger, outcome: 'delivered', hintId: RUN }),
      at(11_000, 'hint.shown', {
        hintId: RUN,
        triggerId: RUN,
        taskId: 'py-a',
        kind: 'task',
        hintIndex: 1,
        text: 'Check the loop bounds.',
        why: '3 failed runs in 2 min',
      }),
      at(15_000, 'hint.rated', { hintId: RUN, rating: 'not_helpful' }),
      at(16_000, 'hint.closed', { hintId: RUN, reason: 'dismissed' }),
      at(30_000, 'support.trigger', { ...trigger, outcome: 'cooldown' }),
    ]);
    expect(data.support).toEqual([
      { t: 10_000, kind: 'delivered', label: 'failed runs: delivered' },
      { t: 11_000, kind: 'hint', label: 'hint 1 shown' },
      { t: 15_000, kind: 'not_helpful', label: 'not helpful' },
      { t: 30_000, kind: 'trigger', label: 'failed runs: cooldown' },
    ]);
  });

  it('shades hidden, offline and idle periods, closing open ones at the end', () => {
    const data = timelineOf([
      at(1_000, 'page.state', { state: 'hidden' }),
      at(4_000, 'page.state', { state: 'visible' }),
      at(5_000, 'page.state', { state: 'pagehide' }),
      at(9_000, 'task.open', {
        taskId: 'py-a',
        taskVersion: 'abcdef012345',
        position: 1,
        total: 1,
      }),
      at(40_000, 'editor.idle', { taskId: 'py-a', state: 'start', idleMs: 30_000 }),
      at(55_000, 'editor.idle', { taskId: 'py-a', state: 'end', idleMs: 45_000 }),
      at(60_000, 'page.state', { state: 'offline' }),
      at(70_000, 'code.edit', {
        taskId: 'py-a',
        docVersion: 1,
        changes: [{ offset: 0, deleted: 0, inserted: 'x' }],
      }),
    ]);
    expect(data.bands).toEqual([
      { start: 1_000, end: 4_000, kind: 'hidden' },
      { start: 5_000, end: 9_000, kind: 'hidden' },
      { start: 10_000, end: 55_000, kind: 'idle' },
      { start: 60_000, end: 70_000, kind: 'offline' },
    ]);
    expect([...data.edits]).toEqual([70_000]);
  });
});

describe('summarize', () => {
  it('describes every event type', () => {
    for (const type of EVENT_TYPES) {
      const e = {
        ...sampleEvent(type, ids),
        serverTs: '2026-12-11T10:00:00.000Z',
        source: 'client' as const,
        synthetic: false,
      };
      expect(summarize(e).length).toBeGreaterThan(0);
    }
  });
});

describe('draw', () => {
  it('rounds steps and formats times', () => {
    expect(roundStep(700)).toBe(1_000);
    expect(roundStep(4_000_000)).toBe(7_200_000);
    expect(clock(62_500)).toBe('1:02');
    expect(clock(62_500, 10_000)).toBe('1:02.5');
    expect(clock(3_725_000)).toBe('1:02:05');
    expect(duration(192_000)).toBe('3 min 12 s');
    expect(duration(400)).toBe('400 ms');
  });

  it('draws one bar per step with events', () => {
    const path = barPath(Float64Array.from([100, 200, 1_500]), 0, 2_000, 1_000);
    expect(path.match(/M/g)).toHaveLength(2);
    expect(barPath(new Float64Array(), 0, 2_000, 1_000)).toBe('');
  });
});
