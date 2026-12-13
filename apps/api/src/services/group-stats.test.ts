import { SAMPLE_PAYLOADS } from '@tunnelma/shared/testing';
import { describe, expect, it } from 'vitest';

import type { StatEvent } from './group-stats';
import { groupSummary } from './group-stats';

const T0 = Date.parse('2026-05-04T10:00:00.000Z');
const at = (minutes: number): string => new Date(T0 + minutes * 60_000).toISOString();

const edit = (participantId: string, inserted: string, deleted = 0): StatEvent => ({
  participantId,
  type: 'code.edit',
  clientTs: at(0),
  payload: { ...SAMPLE_PAYLOADS['code.edit'], changes: [{ offset: 0, deleted, inserted }] },
});

const run = (participantId: string, runId: string, passed: number | null): StatEvent[] => [
  {
    participantId,
    type: 'code.run',
    clientTs: at(0),
    payload: { ...SAMPLE_PAYLOADS['code.run'], runId, status: passed === null ? 'error' : 'ok' },
  },
  ...(passed === null
    ? []
    : [
        {
          participantId,
          type: 'test.result',
          clientTs: at(0),
          payload: { ...SAMPLE_PAYLOADS['test.result'], runId, passed, total: 2 },
        },
      ]),
];

/** A role swap, stored once in each member's session. */
const swap = (triggerId: string, minutes: number, driverId: string): StatEvent[] =>
  ['a', 'b'].map((participantId) => ({
    participantId,
    type: 'script.trigger',
    clientTs: at(minutes),
    payload: { ...SAMPLE_PAYLOADS['script.trigger'], triggerId, script: 'role_swap', driverId },
  }));

describe('groupSummary', () => {
  it('counts what each member did and their share of the group', () => {
    const events: StatEvent[] = [
      edit('a', 'def f():'),
      edit('a', 'xy', 3),
      edit('b', 'ok', 1),
      ...run('a', 'r1', 2),
      ...run('b', 'r2', 1),
      ...run('b', 'r3', null),
      { participantId: 'a', type: 'chat.message', clientTs: at(1), payload: {} },
      { participantId: 'a', type: 'script.shown', clientTs: at(1), payload: {} },
      { participantId: 'b', type: 'script.shown', clientTs: at(1), payload: {} },
    ];
    const [a, b] = groupSummary(['a', 'b'], events, new Date(T0));
    expect(a).toMatchObject({
      participantId: 'a',
      charsTyped: 10,
      charsDeleted: 3,
      runs: 1,
      failedRuns: 0,
      chatMessages: 1,
      promptsShown: 1,
      shares: { typed: 0.833, deleted: 0.75, runs: 0.333, failedRuns: 0, chatMessages: 1 },
    });
    expect(b).toMatchObject({
      charsTyped: 2,
      runs: 2,
      failedRuns: 2,
      chatMessages: 0,
      shares: { runs: 0.667, failedRuns: 1, chatMessages: 0, driver: null },
    });
  });

  it('times each driver from one swap to the next, and the last until the end', () => {
    const events = [...swap('t1', 0, 'a'), ...swap('t2', 5, 'b'), ...swap('t3', 15, 'a')];
    const [a, b] = groupSummary(['a', 'b'], events, new Date(T0 + 20 * 60_000));
    expect(a?.driverMinutes).toBe(10);
    expect(b?.driverMinutes).toBe(10);
    expect(a?.shares.driver).toBe(0.5);
  });

  it('leaves out members who are not listed, such as those who withdrew', () => {
    const summary = groupSummary(['a'], [edit('a', 'abc'), edit('gone', 'abcdef')], new Date(T0));
    expect(summary).toHaveLength(1);
    expect(summary[0]?.shares.typed).toBe(1);
  });
});
