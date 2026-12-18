import type { StoredEvent } from '@tunnelma/shared';
import {
  SessionListResponse,
  SignalFacePayload,
  SignalMousePayload,
  SIGNAL_WINDOW_MS,
  checkAnswers,
  newId,
  testsOf,
} from '@tunnelma/shared';
import { loadTasks } from '@tunnelma/tasks';
import { installHarness, runWithHarness } from '@tunnelma/tasks/harness';
import { loadPyodide } from 'pyodide';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { toEvent } from '../../src/db/mappers';
import { triggerIds } from '../../src/services/support/engine';
import type { TestApp } from '../../src/test/app';
import { startTestApp } from '../../src/test/app';
import { applyChange, keystrokes, slip } from './code';
import type { Demo, DemoSession } from './demo';
import {
  DEMO_JOIN_CODE,
  DEMO_SESSIONS,
  LAB_DEMO_SPEC,
  LAB_TRAINING_SPEC,
  PLANS,
  TRAINING_PARTICIPANTS,
  TRAINING_SPEC,
  buildDemo,
  insertDemo,
  removeSynthetic,
} from './demo';
import { Random } from './random';
import type { RunPython } from './simulate';

const tasks = new Map(loadTasks().map((task) => [task.id, task]));
const NOW = new Date('2026-12-11T09:00:00Z');
let run: RunPython;
let demo: Demo;

const sessionsOf = (d: Demo): DemoSession[] => d.participants.flatMap((p) => p.sessions);
const eventsOf = (session: DemoSession): StoredEvent[] => session.events.map(toEvent);
const allEvents = (): StoredEvent[] => sessionsOf(demo).flatMap(eventsOf);
const participantEvents = (index: number): StoredEvent[] =>
  (demo.participants[index]?.sessions ?? []).flatMap(eventsOf);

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
  it('makes a study with two conditions, three sessions and two questionnaires', () => {
    expect(demo.study).toMatchObject({
      joinCode: DEMO_JOIN_CODE,
      status: 'active',
      synthetic: true,
    });
    expect(demo.study.schedule.map((s) => s.tasks.length)).toEqual([3, 2, 2]);
    expect(demo.study.schedule.map((s) => s.taskSetId)).toEqual(demo.taskSets.map((t) => t._id));
    expect(demo.conditions.map((c) => [c.name, c.support.type])).toEqual([
      ['No support', 'none'],
      ['Scripted hints', 'scripted'],
    ]);
    expect(demo.questionnaires.map((q) => q.when)).toEqual(['post', 'end']);
  });

  it('assigns 16 participants in balanced blocks', () => {
    expect(demo.participants.map((p) => p.participant.code)).toEqual(
      PLANS.map((_, i) => `P${String(i + 1).padStart(3, '0')}`),
    );
    for (const block of demo.allocations) {
      for (const condition of demo.conditions) {
        expect(block.order.filter((id) => id === condition._id)).toHaveLength(2);
      }
    }
    demo.participants.forEach((p, i) => {
      const block = demo.allocations[Math.floor(i / 4)];
      expect(p.participant.conditionId).toBe(block?.order[i % 4]);
      expect(p.participant.assignment).toMatchObject({ method: 'block', block: block?.block });
      for (const s of p.sessions) expect(s.session.conditionId).toBe(p.participant.conditionId);
    });
  });

  it('spreads sessions over the schedule, with drop-outs and a timed-out session tried again', () => {
    for (const p of demo.participants) {
      let index = 1;
      let attempt = 1;
      let before = 0;
      for (const s of p.sessions) {
        expect([s.session.index, s.session.attempt]).toEqual([index, attempt]);
        expect(s.session.tasks.map((t) => t.id)).toEqual(DEMO_SESSIONS[index - 1]?.tasks);
        expect(s.session.startedAt.getTime()).toBeGreaterThan(before);
        expect(s.session.endedAt?.getTime()).toBeLessThan(NOW.getTime());
        expect(p.participant.synthetic && s.session.synthetic).toBe(true);
        expect(s.events.every((e) => e.synthetic && e.sessionId === s.session._id)).toBe(true);
        before = s.session.endedAt?.getTime() ?? 0;
        if (s.session.endReason === 'timeout') attempt += 1;
        else [index, attempt] = [index + 1, 1];
      }
    }
    const reached = demo.participants
      .filter((p) => !p.participant.withdrawnAt)
      .map((p) => Math.max(...p.sessions.map((s) => s.session.index)));
    expect(reached.filter((n) => n < 3).length).toBeGreaterThanOrEqual(3);
    expect(sessionsOf(demo).some((s) => s.session.attempt === 2)).toBe(true);
  });

  it('has one participant who withdrew, whose data the sweep deleted', () => {
    const withdrawn = demo.participants.filter((p) => p.participant.withdrawnAt);
    expect(withdrawn).toHaveLength(1);
    const [p] = withdrawn;
    expect(p?.sessions).toEqual([]);
    expect(p?.consent.withdrawnAt).toEqual(p?.participant.withdrawnAt);
    expect(p?.participant.dataDeletedAt?.getTime()).toBeGreaterThan(
      p?.participant.withdrawnAt?.getTime() ?? Infinity,
    );
    expect(demo.audit.map((a) => [a.action, a.target.label])).toEqual([
      ['participant.withdraw', p?.participant.code],
      ['participant.data_deleted', p?.participant.code],
    ]);
  });

  it('ends sessions in every way: finished, left and timed out', () => {
    const sessions = sessionsOf(demo);
    expect(new Set(sessions.map((s) => s.session.endReason))).toEqual(
      new Set(['finished', 'left', 'timeout']),
    );
    for (const s of sessions) {
      const events = eventsOf(s);
      const end = events.filter((e) => e.type === 'session.end');
      expect(end.map((e) => e.payload)).toEqual(
        s.session.endReason === 'timeout' ? [] : [{ reason: s.session.endReason }],
      );
      const solved = new Set(
        events.flatMap((e) =>
          e.type === 'test.result' && e.payload.passed === e.payload.total
            ? [e.payload.taskId]
            : [],
        ),
      );
      expect(solved.size).toBe(s.sim.solved);
    }
  });

  it('keeps events in time order, received after they happened', () => {
    for (const s of sessionsOf(demo)) {
      const mono = s.events.map((e) => e.clientMono);
      expect(mono).toEqual([...mono].sort((a, b) => a - b));
      const start = s.session.startedAt.getTime();
      const client = s.events.filter((e) => e.source === 'client');
      for (const e of client) expect(e.serverTs.getTime()).toBeGreaterThan(start + e.clientMono);
      for (const e of s.events.filter((e) => e.source === 'server')) {
        expect(e.serverTs.getTime()).toBeGreaterThanOrEqual(start + e.clientMono);
      }
      expect(s.session.lastSeenAt.getTime()).toBeGreaterThanOrEqual(
        Math.max(...client.map((e) => e.serverTs.getTime())),
      );
      // Numbered from 1 on each page load, as the browser's logger does.
      const pages = new Map<string, number[]>();
      for (const e of client) {
        pages.set(e.pageLoadId ?? '', [...(pages.get(e.pageLoadId ?? '') ?? []), e.seq ?? 0]);
      }
      expect(pages.has('')).toBe(false);
      expect(pages.size).toBe(s.sim.loads.length);
      for (const seqs of pages.values()) expect(seqs).toEqual(seqs.map((_, i) => i + 1));
    }
  });

  it('replaying the edits gives every snapshot', () => {
    for (const s of sessionsOf(demo)) {
      const docs = new Map<string, { code: string; version: number }>();
      for (const e of eventsOf(s)) {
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
    for (const s of sessionsOf(demo)) {
      const events = eventsOf(s);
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

  it('logs triggers in both conditions and gives hints only with scripted support', () => {
    const outcomes = (type: 'none' | 'scripted'): Set<string> => {
      const ids = new Set(demo.conditions.filter((c) => c.support.type === type).map((c) => c._id));
      return new Set(
        sessionsOf(demo)
          .filter((s) => ids.has(s.session.conditionId))
          .flatMap(eventsOf)
          .flatMap((e) => (e.type === 'support.trigger' ? [e.payload.outcome] : [])),
      );
    };
    expect(outcomes('none')).toContain('logged_only');
    expect(outcomes('none')).not.toContain('delivered');
    expect(outcomes('scripted')).toContain('delivered');
    expect(outcomes('scripted')).not.toContain('logged_only');
  });

  it('shows each hint given, with its text and why, then rates and closes it', () => {
    const scripted = demo.conditions.find((c) => c.support.type === 'scripted');
    let shownCount = 0;
    for (const s of sessionsOf(demo)) {
      const events = eventsOf(s);
      const shown = new Map<string, number>();
      const closed = new Set<string>();
      for (const e of events) {
        if (e.type === 'support.trigger') {
          expect(e.source).toBe('server');
          expect(e.eventId).toBe(triggerIds(s.session, e.payload.rule, e.clientMono).triggerId);
        }
        if (e.type === 'hint.shown') {
          const trigger = events.find(
            (t) => t.type === 'support.trigger' && t.payload.triggerId === e.payload.triggerId,
          );
          if (trigger?.type !== 'support.trigger') throw new Error('A hint without a trigger');
          expect(trigger.payload).toMatchObject({ outcome: 'delivered', hintId: e.payload.hintId });
          expect(trigger.clientMono).toBeLessThan(e.clientMono);
          expect(e.payload.why).toBe(trigger.payload.reason);
          const texts =
            e.payload.kind === 'task'
              ? (tasks.get(e.payload.taskId)?.hints ?? [])
              : (scripted?.support.templates ?? []);
          expect(e.payload.text).toBe(texts[e.payload.hintIndex - 1]);
          shown.set(e.payload.hintId, e.clientMono);
          shownCount += 1;
        }
        if (e.type === 'hint.rated' || e.type === 'hint.closed') {
          expect(shown.get(e.payload.hintId)).toBeLessThan(e.clientMono);
          expect(closed.has(e.payload.hintId)).toBe(false);
          if (e.type === 'hint.closed') closed.add(e.payload.hintId);
        }
      }
    }
    expect(shownCount).toBeGreaterThan(5);
  });

  it('answers the workload questionnaire after finished sessions, and the acceptance one at the end', () => {
    const [tlx, acceptance] = demo.questionnaires;
    for (const p of demo.participants) {
      for (const [k, s] of p.sessions.entries()) {
        const responses = eventsOf(s).flatMap((e) =>
          e.type === 'questionnaire.response' ? [e] : [],
        );
        const skipped = p.plan.skipsQuestionnaires === true && k === p.sessions.length - 1;
        const expected =
          s.session.endReason !== 'finished' || skipped
            ? []
            : s.session.index === 3
              ? [tlx?._id, acceptance?._id]
              : [tlx?._id];
        expect(responses.map((e) => e.payload.questionnaireId)).toEqual(expected);
        for (const e of responses) {
          const q = demo.questionnaires.find((x) => x._id === e.payload.questionnaireId);
          expect(checkAnswers(q?.versions[0]?.items ?? [], e.payload.answers)).toEqual([]);
          expect(e.source).toBe('server');
          expect(Date.parse(e.serverTs)).toBeGreaterThan(s.session.endedAt?.getTime() ?? Infinity);
        }
      }
    }
  });

  it('lets the hidden state show in the data', () => {
    const byProfile = (profile: string): StoredEvent[] =>
      demo.participants
        .filter((p) => p.plan.profile === profile)
        .flatMap((p) => p.sessions.flatMap(eventsOf));
    const failRate = (profile: string): number => {
      const events = byProfile(profile);
      const runs = events.filter((e) => e.type === 'code.run').length;
      const passed = events.filter(
        (e) => e.type === 'test.result' && e.payload.passed === e.payload.total,
      ).length;
      return 1 - passed / runs;
    };
    expect(failRate('struggling')).toBeGreaterThan(failRate('fluent'));
    const frustration = (profile: string): number => {
      const values = byProfile(profile).flatMap((e) =>
        e.type === 'questionnaire.response'
          ? e.payload.answers.flatMap((a) => (a.itemId === 'frustration' ? [a.value ?? 0] : []))
          : [],
      );
      return values.reduce((a, b) => a + b, 0) / values.length;
    };
    expect(frustration('struggling')).toBeGreaterThan(frustration('fluent'));
  });

  it('shows page reloads, offline gaps and a device clock that is off', () => {
    const states = allEvents().flatMap((e) => (e.type === 'page.state' ? [e.payload.state] : []));
    expect(states).toEqual(expect.arrayContaining(['pagehide', 'offline', 'online', 'hidden']));
    const skewed = participantEvents(4).filter((e) => e.clockOffsetMs !== undefined);
    expect(skewed.length).toBeGreaterThan(0);
    expect(skewed.every((e) => Math.abs((e.clockOffsetMs ?? 0) - 93_412) < 100)).toBe(true);
  });

  it('is the same on every run', () => {
    const again = buildDemo({ researcherId: newId(), tasks, run, now: NOW });
    const shape = (d: Demo): unknown =>
      sessionsOf(d).map((s) => s.events.map((e) => [e.type, e.clientMono, e.clientTs]));
    expect(shape(again)).toEqual(shape(demo));
  });
});

describe('the training-data study', () => {
  it('is closed, with a third of each profile doing all sessions, before now', () => {
    const data = buildDemo({ researcherId: newId(), tasks, run, now: NOW, spec: TRAINING_SPEC });
    expect(data.study).toMatchObject({ status: 'closed', closedAt: NOW, synthetic: true });
    expect(data.taskSets).toEqual([]);
    expect(data.questionnaires).toEqual([]);
    expect(data.participants).toHaveLength(TRAINING_PARTICIPANTS);
    const profiles = data.participants.map((p) => p.plan.profile);
    for (const profile of ['fluent', 'steady', 'struggling'] as const) {
      expect(profiles.filter((p) => p === profile)).toHaveLength(TRAINING_PARTICIPANTS / 3);
    }
    const sessions = sessionsOf(data);
    expect(sessions.every((s) => (s.session.endedAt?.getTime() ?? 0) < NOW.getTime())).toBe(true);
    const answered = sessions
      .flatMap((s) => s.sim.events)
      .filter((e) => e.type === 'checkin.response' && e.payload.outcome === 'answered');
    expect(answered.length).toBeGreaterThan(400);
  });
});

describe('the lab demo', () => {
  let lab: Demo;
  beforeAll(() => {
    lab = buildDemo({ researcherId: newId(), tasks, run, now: NOW, spec: LAB_DEMO_SPEC });
  }, 120_000);

  it('is a lab study with webcam and mouse features, where some decline one of them', () => {
    expect(lab.study).toMatchObject({
      mode: 'lab',
      status: 'active',
      signals: { face: true, mouse: true, faceBlendshapes: false },
    });
    expect(lab.study.schedule).toHaveLength(1);
    expect(lab.participants.map((p) => p.consent.choices)).toEqual(
      LAB_DEMO_SPEC.plans.map((plan) => ({
        face: !plan.declines?.includes('face'),
        mouse: !plan.declines?.includes('mouse'),
      })),
    );
    // The lab training data is the course training data with signals.
    expect(LAB_TRAINING_SPEC.plans).toEqual(TRAINING_SPEC.plans);
    expect(LAB_TRAINING_SPEC.signals).toEqual({ face: true, mouse: true });
  });

  it('records a valid window every 5 s, only of the signals each participant agreed to', () => {
    for (const p of lab.participants) {
      for (const s of p.sessions) {
        for (const [type, schema, agreed] of [
          ['signal.face', SignalFacePayload, p.consent.choices.face],
          ['signal.mouse', SignalMousePayload, p.consent.choices.mouse],
        ] as const) {
          const windows = s.sim.events.filter((e) => e.type === type);
          if (!agreed) {
            expect(windows, `${p.participant.code} ${type}`).toEqual([]);
            continue;
          }
          expect(windows.length).toBeGreaterThan(20);
          for (const [i, w] of windows.entries()) {
            const payload = schema.parse(w.payload);
            expect(payload.windowStartMono).toBeCloseTo(w.at - SIGNAL_WINDOW_MS, 3);
            const next = windows[i + 1];
            if (next) expect(next.at - w.at).toBeGreaterThanOrEqual(SIGNAL_WINDOW_MS);
          }
        }
      }
    }
  });

  it('lets the hidden strain show in the signals', () => {
    const mean = (profile: string, pick: (payload: Record<string, unknown>) => unknown): number => {
      const values = lab.participants
        .filter((p) => p.plan.profile === profile)
        .flatMap((p) => p.sessions.flatMap((s) => s.sim.events))
        .filter((e) => e.type === 'signal.face' || e.type === 'signal.mouse')
        .map((e) => pick(e.payload as unknown as Record<string, unknown>))
        .filter((v): v is number => typeof v === 'number');
      return values.reduce((a, b) => a + b, 0) / values.length;
    };
    expect(mean('struggling', (p) => p.headMovement)).toBeGreaterThan(
      mean('fluent', (p) => p.headMovement),
    );
    expect(mean('struggling', (p) => p.gazeSpread)).toBeGreaterThan(
      mean('fluent', (p) => p.gazeSpread),
    );
    expect(mean('struggling', (p) => p.travelPx)).toBeGreaterThan(
      mean('fluent', (p) => p.travelPx),
    );
  });

  it('leaves the rest of each session as it would be without signals', () => {
    const { signals: _signals, ...courseSpec } = LAB_DEMO_SPEC;
    const without = buildDemo({
      researcherId: newId(),
      tasks,
      run,
      now: NOW,
      spec: courseSpec,
    });
    const work = (d: Demo) =>
      sessionsOf(d).map((s) =>
        s.sim.events.filter((e) => !e.type.startsWith('signal.')).map((e) => [e.type, e.at]),
      );
    expect(work(lab)).toEqual(work(without));
    expect(without.study.mode).toBe('course');
  }, 120_000);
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
    expect(sessions).toHaveLength(sessionsOf(demo).length);
    expect(sessions.some((s) => s.tasksSolved === 3)).toBe(true);
    for (const path of ['export', 'quality', 'live', 'questionnaires']) {
      const res = await app.request('GET', `/api/studies/${id}/${path}`, { cookie });
      expect(res.status, path).toBe(200);
    }

    // Someone tries the demo, and a real study exists next to it.
    const join = await app.request('POST', '/api/participants', {
      body: { joinCode: DEMO_JOIN_CODE, consentVersion: 1, choices: {} },
    });
    expect(join.body).toMatchObject({ code: 'P017' });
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
      participants: 17,
      sessions: sessionsOf(demo).length,
      events: sessionsOf(demo).reduce((n, s) => n + s.events.length, 0),
    });
    expect(await c.studies.countDocuments()).toBe(1);
    expect(await c.conditions.countDocuments()).toBe(1);
    expect(await c.taskSets.countDocuments()).toBe(0);
    expect(await c.allocations.countDocuments()).toBe(0);
    expect(await c.questionnaires.countDocuments()).toBe(0);
    expect(await c.audit.countDocuments({ studyId: id })).toBe(0);
    expect(await c.counters.countDocuments()).toBe(0);
    expect(await c.consents.countDocuments()).toBe(0);
    expect(await c.researchers.countDocuments()).toBe(1);
  });
});
