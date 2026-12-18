import type { EventType, GroupListItem, PayloadOf, StoredEvent } from '@tunnelma/shared';
import { EVENT_TYPES } from '@tunnelma/shared';
import { sampleEvent, sampleIds } from '@tunnelma/shared/testing';
import { describe, expect, it } from 'vitest';

import { barPath, clock, duration, roundStep } from './draw';
import { groupLanes, sessionLanes, summarize, timelineOf } from './lanes';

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

  it('marks generated hints, and scripted hints given in their place', () => {
    const shown = {
      hintId: RUN,
      triggerId: RUN,
      taskId: 'py-a',
      text: 'Which value does the loop start from?',
      why: '3 failed runs in 2 min',
    } as const;
    const data = timelineOf([
      at(11_000, 'hint.shown', { ...shown, kind: 'llm', hintIndex: 1 }),
      at(40_000, 'hint.shown', {
        ...shown,
        kind: 'task',
        hintIndex: 2,
        fallback: 'not_configured',
      }),
    ]);
    expect(data.support.map((m) => m.label)).toEqual([
      'generated hint 1 shown',
      'hint 2 shown in place of a generated one (not configured)',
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

describe('sessionLanes', () => {
  it('adds an estimates lane to sessions with estimates, after support', () => {
    const model = { id: 'course-v1', version: '3808ddf258c5', synthetic: true };
    const data = sessionLanes(
      timelineOf([
        at(60_000, 'state.estimate', {
          estimateId: RUN,
          taskId: 'py-a',
          model,
          state: 'struggling',
          probability: 0.8123,
          features: { runs5m: 3 },
          latencyMs: 4,
        }),
        at(120_000, 'state.estimate', {
          estimateId: RUN,
          taskId: 'py-a',
          model: { id: 'course-v1' },
          state: 'unknown',
          features: { runs5m: 0 },
          latencyMs: 2_000,
          error: 'timeout: The ML service did not answer within 2000 ms.',
        }),
      ]),
    );
    expect(data.lanes.map((l) => l.id)).toEqual([
      'tasks',
      'edits',
      'runs',
      'checkins',
      'support',
      'estimates',
      'page',
    ]);
    const lane = data.lanes.find((l) => l.id === 'estimates');
    expect(lane?.markers).toEqual([
      { t: 60_000, kind: 'struggling', label: 'struggling (0.81)' },
      {
        t: 120_000,
        kind: 'unknown',
        label: 'unknown (timeout: The ML service did not answer within 2000 ms.)',
      },
    ]);
  });

  it('adds a group lane only to sessions worked in a group', () => {
    const solo = sessionLanes(timelineOf([at(1_000, 'page.state', { state: 'hidden' })]));
    expect(solo.lanes.map((l) => l.id)).toEqual([
      'tasks',
      'edits',
      'runs',
      'checkins',
      'support',
      'page',
    ]);
    expect(solo.shade).toEqual([]);

    const pair = sessionLanes(
      timelineOf([
        at(1_000, 'chat.message', { messageId: RUN, taskId: 'py-a', text: 'hi' }),
        at(2_000, 'group.presence', { state: 'offline' }),
        at(5_000, 'group.presence', { state: 'online' }),
        at(6_000, 'script.trigger', {
          triggerId: RUN,
          script: 'explain_before_run',
          reason: 'A member pressed Run',
          outcome: 'cooldown',
          taskId: 'py-a',
        }),
      ]),
    );
    const group = pair.lanes.find((l) => l.id === 'group');
    expect(group?.markers?.map((m) => m.label)).toEqual([
      'message',
      'explain before run: cooldown',
    ]);
    expect(group?.bands).toEqual([{ start: 2_000, end: 5_000, kind: 'apart' }]);
  });
});

describe('groupLanes', () => {
  const A = '01a264e3-365f-76ec-99ce-373b016bbfa1';
  const B = '01a264e3-365f-76ec-99ce-373b016bbfb2';
  const member = (participantId: string, label: 'Violet' | 'Amber', startedAt: string) => ({
    participantId,
    participantCode: 'P001',
    sessionId: participantId,
    index: 1,
    attempt: 1,
    label,
    joinedAt: startedAt,
    startedAt,
    withdrawn: false,
    sessionStatus: 'ended' as const,
    endReason: 'finished' as const,
  });
  const group: GroupListItem = {
    id: RUN,
    studyId: ids.studyId,
    conditionId: RUN,
    code: 'G001',
    sessionIndex: 1,
    formation: 'random',
    team: null,
    formedAt: '2026-12-11T10:00:10.000Z',
    endedAt: '2026-12-11T10:05:00.000Z',
    synthetic: false,
    conditionName: 'Pairs',
    // A started 10 s before the group formed, B as it formed.
    members: [
      member(A, 'Violet', '2026-12-11T10:00:00.000Z'),
      member(B, 'Amber', '2026-12-11T10:00:10.000Z'),
    ],
    tasks: 2,
    tasksSolved: 1,
    status: 'ended',
  };
  const by = (participantId: string, e: StoredEvent): StoredEvent => ({ ...e, participantId });
  const open = (position: number) => ({
    taskId: 'py-a',
    taskVersion: 'abcdef012345',
    position,
    total: 2,
  });
  const trigger = {
    triggerId: RUN,
    script: 'role_swap',
    reason: 'Roles swap every 5 min',
    outcome: 'delivered',
    taskId: 'py-a',
  } as const;

  it('moves each member’s events onto the group’s clock and shares what both logged', () => {
    const data = groupLanes(group, [
      by(A, at(10_000, 'task.open', open(1))),
      by(B, at(0, 'task.open', open(1))),
      by(A, at(12_000, 'code.edit', SAMPLE_EDIT)),
      by(B, at(3_000, 'code.edit', SAMPLE_EDIT)),
      by(A, at(70_000, 'script.trigger', trigger)),
      by(B, at(60_000, 'script.trigger', trigger)),
      by(B, at(61_000, 'chat.message', { messageId: RUN, taskId: 'py-a', text: 'my turn' })),
      by(A, at(130_000, 'task.open', open(2))),
      by(B, at(120_000, 'task.open', open(2))),
    ]);
    expect(data.durationMs).toBe(290_000);
    const lane = (id: string) => data.lanes.find((l) => l.id === id);
    expect(lane('tasks')?.markers?.map((m) => [m.t, m.label])).toEqual([
      [0, '1. py-a'],
      [120_000, '2. py-a'],
    ]);
    expect(lane('scripts')?.markers).toEqual([
      { t: 60_000, kind: 'delivered', label: 'roles: delivered' },
    ]);
    expect(lane('chat')?.markers?.map((m) => m.label)).toEqual(['Amber: my turn']);
    expect([...(lane(`member-${A}`)?.edits ?? [])]).toEqual([2_000]);
    expect([...(lane(`member-${B}`)?.edits ?? [])]).toEqual([3_000]);
    expect(lane(`member-${A}`)?.member).toBe('Violet');
    // Neither member reported anything, so neither has a self-reports lane.
    expect(data.lanes.map((l) => l.id)).toEqual([
      'tasks',
      'chat',
      'scripts',
      `member-${A}`,
      `member-${B}`,
    ]);
  });

  it('adds a lane of check-ins and hint ratings under the member who gave them', () => {
    const data = groupLanes(group, [
      by(
        B,
        at(5_000, 'checkin.response', {
          checkinId: RUN,
          outcome: 'answered',
          itemId: 'stuck',
          rtMs: 900,
        }),
      ),
      by(B, at(8_000, 'hint.rated', { hintId: RUN, rating: 'helpful' })),
    ]);
    expect(data.lanes.map((l) => l.id).slice(-3)).toEqual([
      `member-${A}`,
      `member-${B}`,
      `member-${B}-reports`,
    ]);
    const reports = data.lanes.at(-1);
    expect(reports?.label).toBe('Amber self-reports');
    expect(reports?.markers?.map((m) => [m.t, m.kind])).toEqual([
      [5_000, 'answered'],
      [8_000, 'helpful'],
    ]);
    expect(reports?.markers?.map((m) => reports.what?.(m))).toEqual([
      'Amber’s check-in answered: stuck',
      'Amber rated a hint helpful',
    ]);
  });

  it('has no lane for a member who withdrew', () => {
    const left = {
      ...group,
      members: group.members.map((m) => (m.participantId === B ? { ...m, withdrawn: true } : m)),
    };
    const data = groupLanes(left, [by(B, at(3_000, 'code.edit', SAMPLE_EDIT))]);
    expect(data.lanes.map((l) => l.id)).toEqual(['tasks', 'chat', 'scripts', `member-${A}`]);
  });
});

const SAMPLE_EDIT = {
  taskId: 'py-a',
  docVersion: 1,
  changes: [{ offset: 0, deleted: 0, inserted: 'x' }],
};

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
