import type { EventType, PayloadOf } from '@tunnelma/shared';
import { COURSE_FEATURES, LAB_FEATURES, newId } from '@tunnelma/shared';
import type { SampleIds } from '@tunnelma/shared/testing';
import { sampleEvent } from '@tunnelma/shared/testing';
import { describe, expect, it } from 'vitest';

import { parseCsv } from '../../export/csv';
import type { DatasetSession } from './dataset';
import { DATASET_META_COLUMNS, datasetCsv, datasetRows, readEvents } from './dataset';

const MIN = 60_000;
const STUDY = newId();

function session(groupId: string | null = null, startedAt = 0): DatasetSession & SampleIds {
  const id = newId();
  const participantId = newId();
  return {
    id,
    sessionId: id,
    participantId,
    studyId: STUDY,
    conditionId: 'condition-1',
    groupId,
    startedAt,
  };
}

/** One events.jsonl line: a valid event with the given payload fields. */
function line<T extends EventType>(
  s: SampleIds,
  type: T,
  at: number,
  payload: Partial<PayloadOf<T>>,
): string {
  const { studyId, sessionId, participantId } = s;
  const event = sampleEvent(type, { studyId, sessionId, participantId }, at);
  const groupId = 'groupId' in s && typeof s.groupId === 'string' ? { groupId: s.groupId } : {};
  return JSON.stringify({ ...event, ...groupId, payload: { ...event.payload, ...payload } });
}

/** A failed run (1 of 4 tests) on py-loops. */
function failedRun(s: SampleIds, at: number): string[] {
  const runId = newId();
  return [
    line(s, 'code.run', at, { taskId: 'py-loops', runId, status: 'ok' }),
    line(s, 'test.result', at + 30, { taskId: 'py-loops', runId, passed: 1, total: 4 }),
  ];
}

function checkin(s: SampleIds, at: number, outcome: 'answered' | 'dismissed', itemId: string) {
  const checkinId = newId();
  return [
    line(s, 'checkin.shown', at, { checkinId, taskId: 'py-loops' }),
    line(s, 'checkin.response', at + 3_000, {
      checkinId,
      outcome,
      ...(outcome === 'answered' ? { itemId } : { itemId: undefined }),
      valence: undefined,
      arousal: undefined,
    }),
  ];
}

describe('the training dataset', () => {
  it('has one row per answered check-in, with the features of the moment it appeared', () => {
    const solo = session();
    const jsonl = [
      line(solo, 'task.open', 0, { taskId: 'py-loops' }),
      ...failedRun(solo, 1 * MIN),
      ...failedRun(solo, 2 * MIN),
      ...checkin(solo, 2 * MIN + 100, 'answered', 'frustrated'),
      ...failedRun(solo, 4 * MIN),
      ...checkin(solo, 4 * MIN + 100, 'dismissed', ''),
      ...checkin(solo, 6 * MIN, 'answered', 'engaged'),
      // A browser-only type the dataset does not read.
      line(solo, 'clock.sync', 6 * MIN, {}),
    ].join('\n');
    const rows = datasetRows([solo], readEvents(jsonl));
    expect(rows.map((r) => [r.answer, r.label])).toEqual([
      ['frustrated', 'struggling'],
      ['engaged', 'not_struggling'],
    ]);
    const [first, second] = rows;
    expect(first).toMatchObject({
      participantId: solo.participantId,
      sessionId: solo.id,
      conditionId: 'condition-1',
      groupId: null,
      taskId: 'py-loops',
      atMs: 2 * MIN + 100,
    });
    // Only what came before the check-in appeared: two failed runs, no answer yet.
    expect(first?.features).toMatchObject({ failedRunsInARow: 2, checkinFrustrated: 0 });
    expect(second?.features).toMatchObject({ failedRunsInARow: 3, checkinFrustrated: 1 });
  });

  it('gives a group member the group’s runs on their own time axis', () => {
    const groupId = newId();
    const a = session(groupId, 1_000_000);
    const b = session(groupId, 1_000_000 + 30_000);
    const events = readEvents(
      [
        line(a, 'task.open', 0, { taskId: 'py-loops' }),
        line(b, 'task.open', 0, { taskId: 'py-loops' }),
        // B runs twice; on A's clock that is 30 s later than on B's.
        ...failedRun(b, 2 * MIN),
        ...failedRun(b, 3 * MIN),
        ...checkin(a, 3 * MIN + 40_000, 'answered', 'confused'),
        ...checkin(b, 3 * MIN + 10_000, 'answered', 'neutral'),
      ].join('\n'),
    );
    const rows = datasetRows([a, b], events);
    const ofA = rows.find((r) => r.sessionId === a.id);
    const ofB = rows.find((r) => r.sessionId === b.id);
    expect(ofA?.features.failedRunsInARow).toBe(2);
    expect(ofA?.label).toBe('struggling');
    expect(ofB?.features.failedRunsInARow).toBe(2);
    expect(ofA?.groupId).toBe(groupId);
  });

  it('refuses a line that is not a valid event', () => {
    const s = session();
    const { studyId, sessionId, participantId } = s;
    const event = sampleEvent('code.run', { studyId, sessionId, participantId });
    const bad = JSON.stringify({ ...event, payload: { taskId: 'x' } });
    expect(() => readEvents(`${line(s, 'task.open', 0, {})}\n${bad}`)).toThrow(/line 2/);
  });

  it('writes the meta columns, then every course feature', () => {
    const s = session();
    const jsonl = [
      line(s, 'task.open', 0, { taskId: 'py-loops' }),
      ...checkin(s, MIN, 'answered', 'bored'),
    ].join('\n');
    const csv = datasetCsv(datasetRows([s], readEvents(jsonl)));
    const [row] = parseCsv(csv);
    expect(Object.keys(row ?? {})).toEqual([...DATASET_META_COLUMNS, ...COURSE_FEATURES]);
    expect(row).toMatchObject({ groupId: '', answer: 'bored', label: 'not_struggling' });
    // The row's own answer came after the moment its features describe.
    expect(row?.checkinBored).toBe('0');
  });

  it('adds the minute of signals before each check-in for a lab table, and only then', () => {
    const s = session();
    const signals = (at: number) => [
      line(s, 'signal.face', at, { windowStartMono: at - 5_000, blinks: 3 }),
      line(s, 'signal.mouse', at, { windowStartMono: at - 5_000, clicks: 2 }),
    ];
    const jsonl = [
      line(s, 'task.open', 0, { taskId: 'py-loops' }),
      ...signals(MIN - 10_000),
      ...checkin(s, MIN, 'answered', 'confused'),
      // No windows in the minute before this one: left out of a lab table.
      ...checkin(s, 3 * MIN, 'answered', 'engaged'),
    ].join('\n');

    const course = datasetRows([s], readEvents(jsonl));
    expect(course).toHaveLength(2);
    expect(Object.keys(course[0]?.features ?? {})).toEqual([...COURSE_FEATURES]);

    const lab = { lab: true };
    const rows = datasetRows([s], readEvents(jsonl, lab), lab);
    expect(rows.map((r) => r.answer)).toEqual(['confused']);
    // One window of 5 s each: 3 blinks and 2 clicks, per minute.
    expect(rows[0]?.features).toMatchObject({ blinksPerMin: 36, mouseClicks: 24 });
    const [row] = parseCsv(datasetCsv(rows, lab));
    expect(Object.keys(row ?? {})).toEqual([...DATASET_META_COLUMNS, ...LAB_FEATURES]);
    expect(row?.blinksPerMin).toBe('36');
  });
});
