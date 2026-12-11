import type { StoredEvent } from '@tunnelma/shared';
import { SessionListResponse, newId, testsOf } from '@tunnelma/shared';
import { loadTasks } from '@tunnelma/tasks';
import { installHarness, runWithHarness } from '@tunnelma/tasks/harness';
import { loadPyodide } from 'pyodide';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { toEvent } from '../../src/db/mappers';
import type { TestApp } from '../../src/test/app';
import { startTestApp } from '../../src/test/app';
import { applyChange, keystrokes, slip } from './code';
import type { Demo } from './demo';
import { DEMO_JOIN_CODE, PERSONAS, buildDemo, insertDemo, removeSynthetic } from './demo';
import { Random } from './random';
import type { RunPython } from './simulate';

const tasks = new Map(loadTasks().map((task) => [task.id, task]));
const NOW = new Date('2026-12-11T09:00:00Z');
let run: RunPython;
let demo: Demo;

const eventsOf = (index: number): StoredEvent[] => {
  const participant = demo.participants[index];
  if (!participant) throw new Error(`No participant ${String(index)}`);
  return participant.events.map(toEvent);
};
const allEvents = (): StoredEvent[] => demo.participants.flatMap((_, i) => eventsOf(i));

beforeAll(async () => {
  const python = await loadPyodide();
  installHarness(python);
  run = (code, tests) => runWithHarness(python, code, tests);
  demo = buildDemo({ researcherId: newId(), tasks, run, now: NOW });
}, 120_000);

describe('code', () => {
  it('keystrokes turn one text into the other', () => {
    const random = new Random(1);
    const pairs: [string, string][] = [
      ['', 'print(1)\n'],
      ['def f(x):\n    pass\n', 'def f(x):\n    if x:\n        return 1\n    return 0\n'],
      ['range(n)', 'range(1, n + 1)'],
      ['a long line that goes away\nkeep', 'keep'],
    ];
    for (const [from, to] of pairs) {
      const keys = keystrokes(from, to, { cps: 4, typo: 0.3, hesitation: 1 }, random);
      expect(keys.reduce((code, key) => applyChange(code, key.change), from)).toBe(to);
      expect(keys.every((key) => key.delayMs > 0)).toBe(true);
    }
  });

  it('every slip changes the solution and makes it fail', () => {
    const random = new Random(2);
    for (const task of tasks.values()) {
      for (const kind of ['syntax', 'name', 'logic', 'type'] as const) {
        const wrong = slip(task.solution, kind, random);
        if (wrong === null) continue;
        expect(wrong).not.toBe(task.solution);
      }
      const logic = slip(task.solution, 'logic', random);
      expect(logic, task.id).not.toBeNull();
      const result = run(logic ?? '', testsOf(task));
      expect(result.status === 'ok' && result.tests.every((t) => t.passed), task.id).toBe(false);
    }
  });
});

describe('buildDemo', () => {
  it('makes 12 synthetic participants with one ended session each', () => {
    expect(demo.study).toMatchObject({
      joinCode: DEMO_JOIN_CODE,
      status: 'active',
      synthetic: true,
    });
    expect(demo.participants).toHaveLength(12);
    expect(demo.participants.map((p) => p.participant.code)).toEqual(
      PERSONAS.map((_, i) => `P${String(i + 1).padStart(3, '0')}`),
    );
    for (const p of demo.participants) {
      expect(p.participant.synthetic && p.session.synthetic).toBe(true);
      expect(p.session.status).toBe('ended');
      expect(p.session.startedAt.getTime()).toBeLessThan(NOW.getTime());
      expect(p.events.every((e) => e.synthetic && e.sessionId === p.session._id)).toBe(true);
    }
  });

  it('ends sessions in every way: finished, left and timed out', () => {
    const endings = demo.participants.map((p) => p.session.endReason);
    expect(new Set(endings)).toEqual(new Set(['finished', 'left', 'timeout']));
    demo.participants.forEach((p, i) => {
      const end = eventsOf(i).filter((e) => e.type === 'session.end');
      expect(end.map((e) => e.payload)).toEqual(
        p.session.endReason === 'timeout' ? [] : [{ reason: p.session.endReason }],
      );
      const solved = new Set(
        eventsOf(i).flatMap((e) =>
          e.type === 'test.result' && e.payload.passed === e.payload.total
            ? [e.payload.taskId]
            : [],
        ),
      );
      expect(solved.size).toBe(p.sim.solved);
    });
  });

  it('keeps events in time order, received after they happened', () => {
    for (const p of demo.participants) {
      const mono = p.events.map((e) => e.clientMono);
      expect(mono).toEqual([...mono].sort((a, b) => a - b));
      const start = p.session.startedAt.getTime();
      for (const e of p.events) expect(e.serverTs.getTime()).toBeGreaterThan(start + e.clientMono);
      expect(p.session.lastSeenAt.getTime()).toBeGreaterThanOrEqual(
        Math.max(...p.events.map((e) => e.serverTs.getTime())),
      );
    }
  });

  it('replaying the edits gives every snapshot', () => {
    for (const [i] of demo.participants.entries()) {
      const docs = new Map<string, { code: string; version: number }>();
      for (const e of eventsOf(i)) {
        if (e.type === 'code.snapshot') {
          const doc = docs.get(e.payload.taskId);
          if (doc) expect(doc).toEqual({ code: e.payload.code, version: e.payload.docVersion });
          else expect(e.payload.reason).toBe('open');
          docs.set(e.payload.taskId, { code: e.payload.code, version: e.payload.docVersion });
        }
        if (e.type === 'code.edit') {
          const doc = docs.get(e.payload.taskId);
          if (!doc) throw new Error('An edit before the task opened');
          doc.code = e.payload.changes.reduce(applyChange, doc.code);
          doc.version += e.payload.changes.length;
          expect(doc.version).toBe(e.payload.docVersion);
        }
      }
    }
  });

  it('records what the code really does when it runs', () => {
    for (const [i] of demo.participants.entries()) {
      const events = eventsOf(i);
      let snapshot = '';
      for (const e of events) {
        if (e.type === 'code.snapshot' && e.payload.reason === 'run') snapshot = e.payload.code;
        if (e.type !== 'code.run') continue;
        const task = tasks.get(e.payload.taskId);
        if (!task) throw new Error('Unknown task');
        const result = run(snapshot, testsOf(task));
        expect(e.payload.status).toBe(result.status);
        const tests = events.find(
          (t) => t.type === 'test.result' && t.payload.runId === e.payload.runId,
        );
        const passed = result.tests.filter((t) => t.passed).length;
        expect(tests?.type === 'test.result' ? tests.payload.passed : null).toBe(
          result.status === 'ok' ? passed : null,
        );
      }
    }
  });

  it('answers or closes every check-in it shows', () => {
    const events = allEvents();
    const shown = events.flatMap((e) => (e.type === 'checkin.shown' ? [e.payload.checkinId] : []));
    const closed = events.flatMap((e) =>
      e.type === 'checkin.response' ? [e.payload.checkinId] : [],
    );
    expect(shown.length).toBeGreaterThan(20);
    expect(closed).toEqual(shown);
    const triggers = new Set(
      events.map((e) => (e.type === 'checkin.shown' ? e.payload.trigger : '')),
    );
    expect(triggers).toEqual(new Set(['', 'timer', 'failed_runs', 'idle_after_error']));
  });

  it('lets the hidden state show in the data', () => {
    const failRate = (profile: string): number => {
      const runs = demo.participants
        .filter((p) => p.persona.profile === profile)
        .flatMap((p) => p.events.map(toEvent))
        .flatMap((e) => (e.type === 'code.run' ? [e.payload.runId] : []));
      const passed = allEvents().filter(
        (e) =>
          e.type === 'test.result' &&
          runs.includes(e.payload.runId) &&
          e.payload.passed === e.payload.total,
      ).length;
      return 1 - passed / runs.length;
    };
    expect(failRate('struggling')).toBeGreaterThan(failRate('fluent'));
  });

  it('shows page reloads, offline gaps and a device clock that is off', () => {
    const states = allEvents().flatMap((e) => (e.type === 'page.state' ? [e.payload.state] : []));
    expect(states).toEqual(expect.arrayContaining(['pagehide', 'offline', 'online', 'hidden']));
    const skewed = eventsOf(4).filter((e) => e.clockOffsetMs !== undefined);
    expect(skewed.every((e) => Math.abs((e.clockOffsetMs ?? 0) - 93_412) < 100)).toBe(true);
  });

  it('is the same on every run', () => {
    const again = buildDemo({ researcherId: newId(), tasks, run, now: NOW });
    const shape = (d: Demo): unknown =>
      d.participants.map((p) => p.events.map((e) => [e.type, e.clientMono, e.clientTs]));
    expect(shape(again)).toEqual(shape(demo));
  });
});

describe('insertDemo and removeSynthetic', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await startTestApp();
  });
  afterAll(async () => {
    await app.close();
  });

  it('adds the demo for the researcher pages and removes only synthetic data', async () => {
    const { cookie, researcher } = await app.login('admin');
    const c = app.database.collections;
    await insertDemo(c, buildDemo({ researcherId: researcher._id, tasks, run, now: NOW }));

    const studies = await c.studies.find().toArray();
    const id = studies[0]?._id ?? '';
    const list = await app.request('GET', `/api/studies/${id}/sessions`, { cookie });
    const { sessions } = SessionListResponse.parse(list.body);
    expect(sessions).toHaveLength(12);
    expect(sessions.some((s) => s.tasksSolved === 7)).toBe(true);
    expect((await app.request('GET', `/api/studies/${id}/export`, { cookie })).status).toBe(200);

    // Someone tries the demo, and a real study exists next to it.
    const join = await app.request('POST', '/api/participants', {
      body: { joinCode: DEMO_JOIN_CODE, consentVersion: 1, choices: {} },
    });
    expect(join.body).toMatchObject({ code: 'P013' });
    const real = await app.request('POST', '/api/studies', {
      cookie,
      body: {
        title: 'Real',
        description: '',
        mode: 'course',
        consentText: 'Consent.',
      },
    });
    expect(real.status).toBe(201);

    expect(await removeSynthetic(c)).toEqual({
      studies: 1,
      participants: 13,
      sessions: 12,
      events: demo.participants.reduce((n, p) => n + p.events.length, 0),
    });
    expect(await c.studies.countDocuments()).toBe(1);
    expect(await c.conditions.countDocuments()).toBe(1);
    expect(await c.taskSets.countDocuments()).toBe(0);
    expect(await c.allocations.countDocuments()).toBe(0);
    expect(await c.counters.countDocuments()).toBe(0);
    expect(await c.consents.countDocuments()).toBe(0);
    expect(await c.researchers.countDocuments()).toBe(1);
  });
});
