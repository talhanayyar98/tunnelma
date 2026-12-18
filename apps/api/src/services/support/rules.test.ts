import type { SupportConfig } from '@tunnelma/shared';
import { DEFAULT_SUPPORT } from '@tunnelma/shared';
import { describe, expect, it } from 'vitest';

import type { RuleEvent, Trigger } from './rules';
import { evaluate, hintAt } from './rules';

const S = 1000;

const open = (at: number, taskId = 't1'): RuleEvent => ({
  type: 'task.open',
  clientMono: at,
  payload: { taskId },
});
const run = (at: number, passed: boolean, taskId = 't1'): RuleEvent[] => [
  {
    type: 'code.run',
    clientMono: at,
    payload: { taskId, runId: `run-${String(at)}`, status: 'ok' },
  },
  {
    type: 'test.result',
    clientMono: at,
    payload: { runId: `run-${String(at)}`, passed: passed ? 3 : 1, total: 3 },
  },
];
const fails = (...times: number[]): RuleEvent[] => times.flatMap((t) => run(t * S, false));
const edit = (at: number): RuleEvent => ({
  type: 'code.edit',
  clientMono: at,
  payload: { taskId: 't1' },
});
const answer = (at: number, itemId: string): RuleEvent => ({
  type: 'checkin.response',
  clientMono: at,
  payload: { outcome: 'answered', itemId },
});
const asEvents = (triggers: Trigger[]): RuleEvent[] =>
  triggers.map((t) => ({
    type: 'support.trigger',
    clientMono: t.at,
    payload: { rule: t.rule, taskId: t.taskId, outcome: t.outcome },
  }));

const scripted = (change: Partial<SupportConfig> = {}): SupportConfig => ({
  ...DEFAULT_SUPPORT,
  type: 'scripted',
  rules: [{ kind: 'failed_runs', count: 3, windowSec: 120 }],
  templates: ['Read the error message from the bottom up.'],
  ...change,
});

const decide = (support: SupportConfig, events: RuleEvent[], now: number): Trigger[] =>
  evaluate({ support, events, now, taskHints: () => 2, answerLabel: (id) => `label ${id}` });

/** Feeds each poll's triggers back in, as the API stores them. */
function polls(support: SupportConfig, events: RuleEvent[], times: number[]): Trigger[] {
  const all: Trigger[] = [];
  for (const now of times) {
    all.push(...decide(support, [...events, ...asEvents(all)], now * S));
  }
  return all;
}

describe('failed_runs', () => {
  it('fires at the run that makes enough failures in the window', () => {
    const [trigger, ...rest] = decide(scripted(), [open(0), ...fails(70, 100, 130)], 135 * S);
    expect(rest).toEqual([]);
    expect(trigger).toEqual({
      rule: 'failed_runs',
      at: 130 * S,
      taskId: 't1',
      reason: '3 failed runs in 2 min',
      outcome: 'delivered',
      hint: { kind: 'task', index: 1 },
    });
  });

  it('needs the failures close together, and starts again after a passing run', () => {
    expect(decide(scripted(), [open(0), ...fails(70, 200, 330)], 400 * S)).toEqual([]);
    const passing = [open(0), ...fails(70, 80), ...run(90 * S, true), ...fails(100)];
    expect(decide(scripted(), passing, 120 * S)).toEqual([]);
  });

  it('uses each failure once', () => {
    const events = [open(0), ...fails(70, 80, 90, 100, 110)];
    expect(polls(scripted(), events, [95, 105, 115]).map((t) => t.at)).toEqual([90 * S]);
  });

  it('waits for the test result of a run', () => {
    const waiting: RuleEvent[] = [
      open(0),
      ...fails(70, 80),
      { type: 'code.run', clientMono: 90 * S, payload: { taskId: 't1', runId: 'r', status: 'ok' } },
    ];
    expect(decide(scripted(), waiting, 95 * S)).toEqual([]);
    const errored: RuleEvent[] = [
      open(0),
      ...fails(70, 80),
      {
        type: 'code.run',
        clientMono: 90 * S,
        payload: { taskId: 't1', runId: 'r', status: 'error' },
      },
    ];
    expect(decide(scripted(), errored, 95 * S)).toHaveLength(1);
  });

  it('looks only at the task on screen since it was opened', () => {
    const events = [open(0), ...fails(70, 80), open(85 * S, 't2'), ...run(150 * S, false, 't2')];
    expect(decide(scripted(), events, 160 * S)).toEqual([]);
  });
});

describe('idle_after_error', () => {
  const idle = scripted({ rules: [{ kind: 'idle_after_error', idleSec: 90 }] });

  it('fires when there was no editing for a while after a failed run', () => {
    const events = [open(0), ...fails(70), edit(100 * S)];
    expect(decide(idle, events, 180 * S)).toEqual([]);
    expect(decide(idle, events, 190 * S)).toMatchObject([
      { rule: 'idle_after_error', at: 190 * S, reason: 'No editing for 90 s after a failed run' },
    ]);
  });

  it('does not fire after a passing run, and once per failed run', () => {
    expect(decide(idle, [open(0), ...fails(70), ...run(80 * S, true)], 300 * S)).toEqual([]);
    expect(polls(idle, [open(0), ...fails(70)], [200, 400, 600])).toHaveLength(1);
  });
});

describe('checkin_answer', () => {
  const checkin = scripted({ rules: [{ kind: 'checkin_answer', itemIds: ['frustrated'] }] });

  it('fires on a chosen answer only', () => {
    const events = [open(0), answer(80 * S, 'curious'), answer(90 * S, 'frustrated')];
    expect(decide(checkin, events, 100 * S)).toMatchObject([
      { at: 90 * S, reason: 'You answered “label frustrated” in a check-in' },
    ]);
  });
});

describe('limits and hints', () => {
  it('keeps the first seconds of a task free', () => {
    expect(decide(scripted(), [open(0), ...fails(10, 20, 30)], 40 * S)).toMatchObject([
      { outcome: 'too_early', hint: null },
    ]);
  });

  it('waits the cooldown between hints, then gives the next hint', () => {
    const events = [open(0), ...fails(70, 80, 90, 100, 110, 120, 300, 310, 320)];
    expect(polls(scripted(), events, [400]).map((t) => [t.at / S, t.outcome, t.hint])).toEqual([
      [90, 'delivered', { kind: 'task', index: 1 }],
      [120, 'cooldown', null],
      [320, 'delivered', { kind: 'task', index: 2 }],
    ]);
  });

  it('gives the task’s hints, then the general ones', () => {
    const support = scripted({ cooldownSec: 0, maxPerTask: 5 });
    const events = [open(0), ...fails(...Array.from({ length: 12 }, (_, i) => 70 + i * 10))];
    expect(polls(support, events, [300]).map((t) => [t.outcome, t.hint?.kind ?? null])).toEqual([
      ['delivered', 'task'],
      ['delivered', 'task'],
      ['delivered', 'template'],
      ['no_hint_left', null],
    ]);
  });

  it('stops at the most hints per task', () => {
    const support = scripted({ cooldownSec: 0, maxPerTask: 2 });
    const events = [open(0), ...fails(...Array.from({ length: 9 }, (_, i) => 70 + i * 10))];
    expect(polls(support, events, [300]).map((t) => t.outcome)).toEqual([
      'delivered',
      'delivered',
      'task_limit',
    ]);
  });

  it('logs the same triggers without support, with the same pacing', () => {
    const events = [open(0), ...fails(10, 20, 30, 70, 80, 90, 100, 110, 120, 300, 310, 320)];
    const withHints = polls(scripted(), events, [400]);
    const without = polls(scripted({ type: 'none' }), events, [400]);
    expect(without.map((t) => t.at)).toEqual(withHints.map((t) => t.at));
    expect(without.map((t) => t.outcome)).toEqual(
      withHints.map((t) => (t.outcome === 'delivered' ? 'logged_only' : t.outcome)),
    );
  });

  it('numbers hints across the task’s and the general ones', () => {
    expect(hintAt(1, 2, 1)).toEqual({ kind: 'task', index: 1 });
    expect(hintAt(3, 2, 1)).toEqual({ kind: 'template', index: 1 });
    expect(hintAt(4, 2, 1)).toBeNull();
  });
});

describe('estimated_state', () => {
  const rule = { kind: 'estimated_state' as const, minProbability: 0.7, inARow: 2 };
  const estimate = (at: number, probability: number | undefined): RuleEvent => ({
    type: 'state.estimate',
    clientMono: at * S,
    payload: {
      taskId: 't1',
      state:
        probability === undefined
          ? 'unknown'
          : probability >= 0.5
            ? 'struggling'
            : 'not_struggling',
      ...(probability !== undefined && { probability }),
    },
  });

  it('fires after enough confident estimates in a row; unknown ones do not break the row', () => {
    const support = scripted({ rules: [rule], cooldownSec: 0 });
    const events = [open(0), estimate(60, 0.8), estimate(120, undefined), estimate(180, 0.75)];
    expect(decide(support, events, 200 * S)).toMatchObject([
      {
        rule: 'estimated_state',
        at: 180 * S,
        outcome: 'delivered',
        reason: 'An estimate from your recent runs and check-ins suggested you might be stuck',
      },
    ]);
  });

  it('starts the row again after a low estimate, and uses each estimate once', () => {
    const support = scripted({ rules: [rule], cooldownSec: 0 });
    const events = [open(0), estimate(60, 0.8), estimate(120, 0.3), estimate(180, 0.9)];
    expect(decide(support, events, 200 * S)).toEqual([]);
    const more = [...events, estimate(240, 0.9), estimate(300, 0.9)];
    expect(polls(support, more, [250, 310]).map((t) => t.at / S)).toEqual([240]);
  });

  it('names the signals a lab model used', () => {
    const triggers = evaluate({
      support: scripted({ rules: [rule], cooldownSec: 0 }),
      events: [open(0), estimate(60, 0.8), estimate(120, 0.8)],
      now: 130 * S,
      taskHints: () => 0,
      answerLabel: (id) => id,
      estimateSignals: ['camera'],
    });
    expect(triggers[0]?.reason).toBe(
      'An estimate from your recent runs, check-ins and camera suggested you might be stuck',
    );
  });
});

describe('generated hints', () => {
  it('deliver every trigger the limits allow, with the hint written afterwards', () => {
    const support = scripted({ type: 'llm', cooldownSec: 0, maxPerTask: 4 });
    const events = [open(0), ...fails(...Array.from({ length: 12 }, (_, i) => 70 + i * 10))];
    expect(polls(support, events, [300]).map((t) => [t.outcome, t.hint])).toEqual([
      ['delivered', null],
      ['delivered', null],
      ['delivered', null],
      ['delivered', null],
    ]);
  });
});
