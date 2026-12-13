import type {
  EventType,
  HintShownPayload,
  LivePrompt,
  PayloadOf,
  SharedRun,
  Task,
} from '@tunnelma/shared';
import { DEFAULT_CHECKIN_CONFIG, newId } from '@tunnelma/shared';
import { describe, expect, it } from 'vitest';

import type { RunAnswer } from '../live/group-live';
import type { CodeRunner, RunResult } from '../runner/types';
import type { EventLog, GroupLink, GroupStart } from './controller';
import { StudyController } from './controller';
import type { Work, WorkStore } from './work';

const TASKS: Task[] = ['py-a', 'py-b'].map((id) => ({
  id,
  version: 'abcdef012345',
  title: id,
  language: 'python',
  difficulty: 'easy',
  tags: [],
  prompt: 'Do it.',
  starterCode: `# ${id}\n`,
  exampleTests: '',
  tests: 'def test_x():\n    pass\n',
  revision: 1,
}));

const PASS: RunResult = {
  status: 'ok',
  durationMs: 5,
  stdout: '',
  stderr: '',
  error: null,
  tests: [{ name: 'test_x', passed: true }],
};
const FAIL: RunResult = { ...PASS, tests: [{ name: 'test_x', passed: false, message: 'no' }] };
const ERROR: RunResult = {
  ...PASS,
  status: 'error',
  stderr: 'Line 1: NameError',
  error: { type: 'NameError', message: 'x', line: 1 },
  tests: [],
};

interface Logged {
  type: EventType;
  payload: unknown;
}

function setup(options: { store?: WorkStore; results?: RunResult[]; group?: GroupStart } = {}) {
  const events: Logged[] = [];
  const clock = { t: 0 };
  const logger: EventLog = {
    log<T extends EventType>(type: T, payload: PayloadOf<T>) {
      events.push({ type, payload });
      return 'id';
    },
    now: () => clock.t,
  };
  const results = [...(options.results ?? [])];
  const ran: string[] = [];
  const runner: CodeRunner = {
    ready: () => Promise.resolve(),
    run: (code) => {
      ran.push(code);
      return Promise.resolve(results.shift() ?? PASS);
    },
    dispose: () => undefined,
  };
  const store = options.store ?? memoryStore();
  const code = new Map<string, string>();
  const controller = new StudyController({
    sessionId: 's1',
    tasks: TASKS,
    checkins: DEFAULT_CHECKIN_CONFIG,
    logger,
    runner,
    store,
    random: () => 0.5,
    ...(options.group && { group: options.group }),
  });
  controller.attachEditor((taskId) => code.get(taskId) ?? null);
  const ticks = (seconds: number) => {
    for (let i = 0; i < seconds; i++) {
      clock.t += 1000;
      controller.tick();
    }
  };
  const types = () => events.map((e) => e.type);
  const last = <T extends EventType>(type: T) =>
    events.filter((e) => e.type === type).at(-1)?.payload as PayloadOf<T> | undefined;
  return { controller, events, clock, code, ran, store, ticks, types, last };
}

function memoryStore(): WorkStore & { saved: Map<string, Work> } {
  const saved = new Map<string, Work>();
  return {
    saved,
    load: (id) => saved.get(id) ?? null,
    save: (id, work) => saved.set(id, structuredClone(work)),
    clear: (id) => saved.delete(id),
  };
}

async function ready(controller: StudyController) {
  await Promise.resolve();
  expect(controller.getState().runner).toBe('ready');
}

describe('StudyController', () => {
  it('opens the first task with a snapshot of the starter code', () => {
    const { controller, types, last } = setup();
    controller.start();
    controller.stop();
    controller.start(); // React starts effects twice in development
    controller.stop();
    expect(types()).toEqual(['task.open', 'code.snapshot']);
    expect(last('task.open')).toEqual({
      taskId: 'py-a',
      taskVersion: 'abcdef012345',
      position: 1,
      total: 2,
    });
    expect(last('code.snapshot')).toEqual({
      taskId: 'py-a',
      docVersion: 0,
      reason: 'open',
      code: '# py-a\n',
    });
  });

  it('groups the edits of a second into one code.edit and keeps a draft', () => {
    const { controller, code, ticks, last, events, store } = setup();
    controller.start();
    controller.stop();
    controller.edited([{ rangeOffset: 0, rangeLength: 0, text: 'x' }]);
    controller.edited([{ rangeOffset: 1, rangeLength: 0, text: 'y' }]);
    code.set('py-a', 'xy# py-a\n');
    ticks(1);
    expect(events.filter((e) => e.type === 'code.edit')).toHaveLength(1);
    expect(last('code.edit')).toEqual({
      taskId: 'py-a',
      docVersion: 2,
      changes: [
        { offset: 0, deleted: 0, inserted: 'x' },
        { offset: 1, deleted: 0, inserted: 'y' },
      ],
    });
    expect(store.load('s1')?.tasks['py-a']).toEqual({
      code: 'xy# py-a\n',
      docVersion: 2,
      solved: false,
    });

    // After a reload the draft, the version and the open task come back.
    controller.open(1);
    const again = setup({ store });
    expect(again.controller.getState().position).toBe(1);
    expect(again.controller.initialCode('py-a')).toBe('xy# py-a\n');
    again.controller.open(0);
    expect(again.last('code.snapshot')).toMatchObject({ taskId: 'py-a', docVersion: 2 });
  });

  it('takes a snapshot every 30 s, only if the code changed', () => {
    const { controller, ticks, events } = setup();
    controller.start();
    controller.stop();
    ticks(30);
    expect(events.filter((e) => e.type === 'code.snapshot')).toHaveLength(1);
    controller.edited([{ rangeOffset: 0, rangeLength: 0, text: 'x' }]);
    ticks(30);
    expect(events.filter((e) => e.type === 'code.snapshot')).toHaveLength(2);
  });

  it('runs the code and logs the run, the tests and a snapshot', async () => {
    const { controller, code, ran, types, last } = setup({ results: [PASS] });
    await ready(controller);
    controller.start();
    controller.stop();
    code.set('py-a', 'print(1)\n');
    await controller.run();
    expect(ran).toEqual(['print(1)\n']);
    expect(types().slice(2)).toEqual(['code.snapshot', 'code.run', 'test.result']);
    expect(last('code.snapshot')?.reason).toBe('run');
    expect(last('test.result')).toMatchObject({ passed: 1, total: 1 });
    expect(controller.getState().solved['py-a']).toBe(true);
  });

  it('logs the error of a failed run', async () => {
    const { controller, types, last } = setup({ results: [ERROR] });
    await ready(controller);
    await controller.run();
    expect(types()).toEqual(['code.snapshot', 'code.run', 'code.error']);
    expect(last('code.error')).toMatchObject({ errorType: 'NameError', line: 1 });
    expect(controller.getState().solved['py-a']).toBe(false);
  });

  it('asks how the student feels after 3 failed runs, ignoring answers in the first 700 ms', async () => {
    const { controller, clock, last, types } = setup({ results: [FAIL, ERROR, FAIL] });
    await ready(controller);
    await controller.run();
    await controller.run();
    await controller.run();
    expect(controller.getState().checkin).toMatchObject({ trigger: 'failed_runs' });
    expect(last('checkin.shown')).toMatchObject({
      trigger: 'failed_runs',
      reason: '3 failed runs in 2 min',
      taskId: 'py-a',
    });

    clock.t += 300;
    expect(controller.answerCheckin({ itemId: 'confused' })).toBe(false);
    clock.t += 500;
    expect(controller.answerCheckin({ itemId: 'confused' })).toBe(true);
    expect(last('checkin.response')).toEqual({
      checkinId: last('checkin.shown')?.checkinId,
      outcome: 'answered',
      itemId: 'confused',
      rtMs: 800,
    });
    expect(controller.getState().checkin).toBeNull();
    expect(types().filter((t) => t === 'checkin.response')).toHaveLength(1);
  });

  it('closes an unanswered card after 60 s', () => {
    const { controller, ticks, last } = setup();
    ticks(300); // the timer check-in
    expect(controller.getState().checkin?.trigger).toBe('timer');
    ticks(59);
    expect(controller.getState().checkin).not.toBeNull();
    ticks(1);
    expect(controller.getState().checkin).toBeNull();
    expect(last('checkin.response')).toMatchObject({ outcome: 'expired', rtMs: 60_000 });
  });

  it('logs idle periods and ends them when the student leaves the task', () => {
    const { controller, ticks, events, last } = setup();
    controller.start();
    controller.stop();
    ticks(30);
    expect(last('editor.idle')).toEqual({ taskId: 'py-a', state: 'start', idleMs: 30_000 });
    ticks(10);
    controller.open(1);
    expect(last('editor.idle')).toEqual({ taskId: 'py-a', state: 'end', idleMs: 40_000 });
    expect(last('task.open')).toMatchObject({ taskId: 'py-b', position: 2 });
    expect(events.filter((e) => e.type === 'editor.idle')).toHaveLength(2);
  });

  it('ends with "left" unless every task is solved, closing an open card', async () => {
    const { controller, ticks, last } = setup();
    ticks(300);
    expect(controller.finish()).toBe('left');
    expect(last('checkin.response')?.outcome).toBe('dismissed');
    expect(last('session.end')).toEqual({ reason: 'left' });
    expect(controller.getState().finished).toBe(true);
    await controller.run();
    expect(last('code.run')).toBeUndefined();

    const all = setup({ results: [PASS, PASS] });
    await ready(all.controller);
    await all.controller.run();
    all.controller.open(1);
    await all.controller.run();
    expect(all.controller.finish()).toBe('finished');
  });

  it('reports a runner that cannot start', async () => {
    const controller = new StudyController({
      sessionId: 's',
      tasks: TASKS,
      checkins: DEFAULT_CHECKIN_CONFIG,
      logger: { log: () => null, now: () => 0 },
      runner: {
        ready: () => Promise.reject(new Error('no wasm')),
        run: () => Promise.reject(new Error('no')),
        dispose: () => undefined,
      },
      store: memoryStore(),
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.getState().runner).toBe('failed');
  });
});

describe('hints', () => {
  const hint = (taskId = 'py-a'): PayloadOf<'hint.shown'> => ({
    hintId: newId(),
    triggerId: newId(),
    taskId,
    kind: 'task',
    hintIndex: 1,
    text: 'Which two values give the minutes in a day?',
    why: '3 failed runs in 2 min',
  });
  const shown = (events: { type: EventType }[]) =>
    events.filter((e) => e.type === 'hint.shown').length;

  it('shows a hint for the task on screen once, and logs its rating and dismissal', () => {
    const { controller, events, last } = setup();
    controller.start();
    const a = hint();
    controller.hintsArrived([a, hint('py-b')]);
    controller.hintsArrived([a]);
    expect(controller.getState().hints.map((h) => h.hintId)).toEqual([a.hintId]);
    expect(shown(events)).toBe(1);
    expect(last('hint.shown')).toEqual(a);

    controller.rateHint(a.hintId, 'helpful');
    expect(last('hint.rated')).toEqual({ hintId: a.hintId, rating: 'helpful' });
    expect(controller.getState().hints[0]?.rating).toBe('helpful');
    controller.dismissHint(a.hintId);
    expect(last('hint.closed')).toEqual({ hintId: a.hintId, reason: 'dismissed' });
    expect(controller.getState().hints).toEqual([]);
  });

  it('closes hints when the task changes and when the session ends', () => {
    const { controller, last } = setup();
    controller.start();
    const a = hint();
    controller.hintsArrived([a]);
    controller.open(1);
    expect(last('hint.closed')).toEqual({ hintId: a.hintId, reason: 'task_changed' });
    const b = hint('py-b');
    controller.hintsArrived([b]);
    controller.finish();
    expect(last('hint.closed')).toEqual({ hintId: b.hintId, reason: 'session_end' });
  });

  it('keeps a hint on screen across a reload', () => {
    const first = setup();
    first.controller.start();
    const a: HintShownPayload = hint();
    first.controller.hintsArrived([a]);
    const again = setup({ store: first.store });
    again.controller.start();
    expect(again.controller.getState().hints.map((h) => h.hintId)).toEqual([a.hintId]);
    again.controller.hintsArrived([a]);
    expect(shown(again.events)).toBe(0);
  });
});

/**
 * A group's live connection as the controller sees it. `answers`: the server's answers to run
 * requests in turn; a number allows the run at that version.
 */
function groupLink(answers: (number | RunAnswer | null)[] = []) {
  const sent: string[] = [];
  const shared: SharedRun[] = [];
  let online = true;
  const link: GroupLink = {
    requestRun: (runId, taskId, confirmed = false) => {
      sent.push(`run.request ${taskId}${confirmed ? ' confirmed' : ''}`);
      const answer = answers.shift() ?? null;
      return Promise.resolve(
        typeof answer === 'number' ? { kind: 'allowed', docVersion: answer } : answer,
      );
    },
    shareRun: (run) => {
      shared.push(run);
    },
    goto: (position) => {
      if (online) sent.push(`task.goto ${String(position)}`);
      return online;
    },
  };
  return {
    link,
    sent,
    shared,
    goOffline: () => {
      online = false;
    },
  };
}

describe('StudyController in a group', () => {
  const MEMBER = newId();

  it('starts on the group’s task and leaves the code’s edits and snapshots to the server', () => {
    const { link } = groupLink();
    const { controller, code, ticks, types, last } = setup({
      group: { link, position: 1, solved: ['py-a'] },
    });
    controller.start();
    controller.stop();
    expect(controller.getState()).toMatchObject({ position: 1, solved: { 'py-a': true } });
    controller.edited([{ rangeOffset: 0, rangeLength: 0, text: 'x' }]);
    code.set('py-b', 'x# py-b\n');
    ticks(40);
    expect(types()).toEqual(['task.open', 'editor.idle']);
    expect(last('task.open')).toMatchObject({ taskId: 'py-b', position: 2 });
  });

  it('moves only when the server says the group moved, and logs who moved it', () => {
    const g = groupLink();
    const { controller, last, types } = setup({ group: { link: g.link, position: 0, solved: [] } });
    controller.start();
    controller.stop();
    controller.open(1);
    expect(g.sent).toEqual(['task.goto 1']);
    expect(controller.getState().position).toBe(0);
    controller.groupMoved(1, MEMBER);
    expect(controller.getState().position).toBe(1);
    expect(last('task.open')).toMatchObject({ taskId: 'py-b', position: 2, by: MEMBER });
    expect(types()).toEqual(['task.open', 'task.open']);

    g.goOffline();
    controller.open(0);
    expect(controller.getState().problem).toMatch(/not connected/);
    controller.dismissProblem();
    expect(controller.getState().problem).toBeNull();
  });

  it('runs the shared code at the version the server gives, and shares the result', async () => {
    const g = groupLink([5]);
    const { controller, code, last, types } = setup({
      group: { link: g.link, position: 0, solved: [] },
    });
    await ready(controller);
    code.set('py-a', 'print(1)\n');
    await controller.run();
    expect(g.sent).toEqual(['run.request py-a']);
    expect(types()).toEqual(['code.snapshot', 'code.run', 'test.result']);
    expect(last('code.snapshot')).toEqual({
      taskId: 'py-a',
      docVersion: 5,
      reason: 'run',
      code: 'print(1)\n',
    });
    expect(last('code.run')).toMatchObject({ docVersion: 5 });
    expect(g.shared).toHaveLength(1);
    expect(g.shared[0]).toMatchObject({ taskId: 'py-a', status: 'ok' });
    expect(controller.getState().solved['py-a']).toBe(true);
  });

  it('does not run without the server’s go-ahead', async () => {
    const g = groupLink([null]);
    const { controller, ran, types } = setup({ group: { link: g.link, position: 0, solved: [] } });
    await ready(controller);
    await controller.run();
    expect(ran).toEqual([]);
    expect(types()).toEqual([]);
    expect(controller.getState().running).toBe(false);
    expect(controller.getState().problem).toMatch(/not connected/);
  });

  it('shows another member’s run, and a full pass solves the task here too', () => {
    const { link } = groupLink();
    const { controller } = setup({ group: { link, position: 0, solved: [] } });
    controller.groupRan(
      MEMBER,
      {
        runId: newId(),
        taskId: 'py-a',
        status: 'ok',
        durationMs: 4,
        stdout: 'hi\n',
        stderr: '',
        error: null,
        tests: [{ name: 'test_x', passed: true }],
      },
      true,
    );
    const state = controller.getState();
    expect(state.results['py-a']?.stdout).toBe('hi\n');
    expect(state.runBy['py-a']).toBe(MEMBER);
    expect(state.solved['py-a']).toBe(true);
  });

  it('catches up with the group after reconnecting', () => {
    const { link } = groupLink();
    const { controller, last } = setup({ group: { link, position: 0, solved: [] } });
    controller.start();
    controller.stop();
    controller.groupJoined({ position: 1, solved: ['py-a'] });
    expect(controller.getState()).toMatchObject({ position: 1, solved: { 'py-a': true } });
    expect(last('task.open')).toMatchObject({ taskId: 'py-b' });
    expect(last('task.open')).not.toHaveProperty('by');
  });
});

describe('collaboration prompts', () => {
  const ME = newId();
  const prompt = (patch: Partial<LivePrompt> = {}): LivePrompt => ({
    triggerId: newId(),
    script: 'role_swap',
    text: 'Swap roles: Amber types (driver), you guide (navigator).',
    why: 'Roles swap every 5 min',
    runId: null,
    by: null,
    ...patch,
  });

  it('shows a prompt once, logs it, and closes it with OK or ×', () => {
    const { link } = groupLink();
    const { controller, events, clock } = setup({ group: { link, position: 0, solved: [] } });
    const swap = prompt();
    controller.groupPrompt(swap);
    controller.groupPrompt(swap);
    expect(controller.getState().prompts).toHaveLength(1);
    expect(events.filter((e) => e.type === 'script.shown')).toEqual([
      {
        type: 'script.shown',
        payload: { triggerId: swap.triggerId, script: 'role_swap', text: swap.text, why: swap.why },
      },
    ]);
    clock.t = 4_000;
    controller.acknowledgePrompt(swap.triggerId);
    const nudge = prompt({ script: 'turn_taking', text: 'Switch?', why: 'One member typed' });
    controller.groupPrompt(nudge);
    controller.dismissPrompt(nudge.triggerId);
    expect(events.filter((e) => e.type === 'script.closed').map((e) => e.payload)).toEqual([
      { triggerId: swap.triggerId, reason: 'acknowledged' },
      { triggerId: nudge.triggerId, reason: 'dismissed' },
    ]);
    expect(controller.getState().prompts).toEqual([]);
  });

  it('replaces an older prompt of the same script, and closes all when the task changes', () => {
    const { link } = groupLink();
    const { controller, last } = setup({ group: { link, position: 0, solved: [] } });
    const first = prompt();
    const second = prompt();
    controller.groupPrompt(first);
    controller.groupPrompt(second);
    expect(last('script.closed')).toEqual({ triggerId: first.triggerId, reason: 'replaced' });
    expect(controller.getState().prompts.map((p) => p.triggerId)).toEqual([second.triggerId]);
    controller.groupMoved(1);
    expect(last('script.closed')).toEqual({ triggerId: second.triggerId, reason: 'task_changed' });
    expect(controller.getState().prompts).toEqual([]);
  });

  it('keeps a run waiting for "Run now", then runs it and logs how long the group talked', async () => {
    const explain = (runId: string) =>
      prompt({
        script: 'explain_before_run',
        text: 'Before you run it, tell each other what you expect to happen.',
        why: 'You pressed Run',
        runId,
        by: ME,
      });
    // The prompt names the controller's own run; the confirmed request is allowed at version 8.
    const g = groupLink([8]);
    const asked: { prompt: LivePrompt | null } = { prompt: null };
    const link: GroupLink = {
      ...g.link,
      requestRun: (runId, taskId, confirmed) => {
        if (confirmed) return g.link.requestRun(runId, taskId, true);
        const waiting = explain(runId);
        asked.prompt = waiting;
        return Promise.resolve({ kind: 'prompt', prompt: waiting });
      },
    };
    const { controller, ran, clock, last, types } = setup({
      group: { link, position: 0, solved: [] },
    });
    await ready(controller);
    await controller.run();
    expect(ran).toEqual([]);
    const state = controller.getState();
    expect(state.running).toBe(false);
    expect(state.waitingRun?.triggerId).toBe(asked.prompt?.triggerId);
    expect(state.prompts).toHaveLength(1);

    // Run (or "Run now") goes ahead with the same run.
    clock.t = 12_500;
    await controller.run();
    expect(g.sent).toEqual(['run.request py-a confirmed']);
    expect(ran).toHaveLength(1);
    expect(last('script.closed')).toEqual({
      triggerId: asked.prompt?.triggerId,
      reason: 'acknowledged',
      waitedMs: 12_500,
    });
    expect(last('code.run')).toMatchObject({ docVersion: 8 });
    expect(types().slice(-4)).toEqual([
      'script.closed',
      'code.snapshot',
      'code.run',
      'test.result',
    ]);
    expect(controller.getState()).toMatchObject({ waitingRun: null, prompts: [] });
  });

  it('drops the waiting run when its prompt is closed', async () => {
    const asked: { prompt: LivePrompt | null } = { prompt: null };
    const { link } = groupLink();
    link.requestRun = (runId) => {
      const waiting = prompt({ script: 'explain_before_run', runId, by: ME });
      asked.prompt = waiting;
      return Promise.resolve({ kind: 'prompt', prompt: waiting });
    };
    const { controller, ran } = setup({ group: { link, position: 0, solved: [] } });
    await ready(controller);
    await controller.run();
    controller.dismissPrompt(asked.prompt?.triggerId ?? '');
    expect(controller.getState().waitingRun).toBeNull();
    expect(ran).toEqual([]);
  });

  it('keeps prompts on screen across a reload, and does not show a seen one again', () => {
    const store = memoryStore();
    const { link } = groupLink();
    const first = setup({ store, group: { link, position: 0, solved: [] } });
    const shown = prompt();
    const closed = prompt({ script: 'turn_taking' });
    first.controller.groupPrompt(shown);
    first.controller.groupPrompt(closed);
    first.controller.acknowledgePrompt(closed.triggerId);

    const again = setup({ store, group: { link, position: 0, solved: [] } });
    expect(again.controller.getState().prompts.map((p) => p.triggerId)).toEqual([shown.triggerId]);
    again.controller.groupPrompt(closed);
    expect(again.types()).toEqual([]);
  });
});
