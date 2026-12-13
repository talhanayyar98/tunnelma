import type { StoredEvent } from '@tunnelma/shared';
import { GroupListResponse, newId, QualityResponse } from '@tunnelma/shared';
import type { GroupEventsResponse } from '@tunnelma/shared';
import { loadTasks } from '@tunnelma/tasks';
import { installHarness, runWithHarness } from '@tunnelma/tasks/harness';
import { loadPyodide } from 'pyodide';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { toEvent } from '../../src/db/mappers';
import { applyChanges } from '../../src/live/recorder';
import type { TestApp } from '../../src/test/app';
import { startTestApp } from '../../src/test/app';
import { removeSynthetic } from './demo';
import type { PairsDemo } from './pairs';
import { PAIRS_JOIN_CODE, buildPairsDemo, insertPairsDemo } from './pairs';
import type { RunPython } from './simulate';

const tasks = new Map(loadTasks().map((task) => [task.id, task]));
const NOW = new Date('2026-12-11T09:00:00Z');
let run: RunPython;
let demo: PairsDemo;
let events: StoredEvent[];

beforeAll(async () => {
  const python = await loadPyodide();
  installHarness(python);
  run = (code, tests) => runWithHarness(python, code, tests);
  demo = buildPairsDemo({ researcherId: newId(), tasks, run, now: NOW });
  events = demo.events.map(toEvent);
}, 120_000);

const conditionNamed = (name: string): string =>
  demo.conditions.find((c) => c.name === name)?._id ?? 'missing';

describe('buildPairsDemo', () => {
  it('makes nine pairs and one participant who worked alone', () => {
    expect(demo.participants).toHaveLength(19);
    expect(demo.groups).toHaveLength(9);
    expect(demo.groups.map((g) => g.code)).toEqual(
      Array.from({ length: 9 }, (_, i) => `G00${String(i + 1)}`),
    );
    const alone = demo.sessions.filter((s) => s.groupState === 'alone');
    expect(alone).toHaveLength(1);
    expect(alone[0]?.groupId).toBeNull();
    // Each pair's members share a condition, and every session is in one group or alone.
    for (const group of demo.groups) {
      const sessions = demo.sessions.filter((s) => s.groupId === group._id);
      expect(sessions).toHaveLength(2);
      expect(new Set(sessions.map((s) => s.conditionId))).toEqual(new Set([group.conditionId]));
      expect(group.endedAt?.getTime()).toBe(
        Math.max(...sessions.map((s) => s.endedAt?.getTime() ?? 0)),
      );
    }
    const left = demo.sessions.filter((s) => s.endReason === 'left' && s.groupId !== null);
    expect(left.length).toBeGreaterThanOrEqual(1);
  });

  it('names the member behind every edit, run and message, and the edits rebuild the code', () => {
    for (const e of events) {
      const session = demo.sessions.find((s) => s._id === e.sessionId);
      expect(session?.participantId).toBe(e.participantId);
    }
    for (const group of demo.groups) {
      const own = events.filter((e) => e.groupId === group._id);
      const edits = own.flatMap((e) => (e.type === 'code.edit' ? [e] : []));
      for (const taskId of new Set(edits.map((e) => e.payload.taskId))) {
        const task = tasks.get(taskId);
        const ordered = edits
          .filter((e) => e.payload.taskId === taskId)
          .sort((a, b) => a.payload.docVersion - b.payload.docVersion);
        const code = ordered.reduce(
          (text, e) => applyChanges(text, e.payload.changes),
          task?.starterCode ?? '',
        );
        // The last run's snapshot has the exact code at its version.
        const last = own
          .flatMap((e) =>
            e.type === 'code.snapshot' && e.payload.reason === 'run' && e.payload.taskId === taskId
              ? [e.payload]
              : [],
          )
          .sort((a, b) => a.docVersion - b.docVersion)
          .at(-1);
        if (last && last.docVersion === ordered.at(-1)?.payload.docVersion) {
          expect(code).toBe(last.code);
        }
      }
      // Group events carry the group, from when it formed.
      const formed = own.find((e) => e.type === 'group.formed');
      expect(formed).toBeDefined();
    }
  });

  it('follows the script rules: prompts only where the condition shows them', () => {
    const triggers = events.flatMap((e) => (e.type === 'script.trigger' ? [e] : []));
    const conditionOf = new Map(demo.sessions.map((s) => [s._id, s.conditionId]));
    const inCondition = (name: string) =>
      triggers.filter((t) => conditionOf.get(t.sessionId) === conditionNamed(name));
    const scripts = (name: string) => new Set(inCondition(name).map((t) => t.payload.script));

    // Log only: explain and turn-taking are logged, never shown; no roles.
    expect(scripts('Pairs')).toEqual(new Set(['explain_before_run', 'turn_taking']));
    expect(inCondition('Pairs').some((t) => t.payload.outcome === 'delivered')).toBe(false);
    // With scripts: all three, delivered, and roles that swap.
    expect(scripts('Pairs with scripts')).toEqual(
      new Set(['role_swap', 'explain_before_run', 'turn_taking']),
    );
    const delivered = inCondition('Pairs with scripts').filter(
      (t) => t.payload.outcome === 'delivered',
    );
    expect(new Set(delivered.map((t) => t.payload.script)).size).toBe(3);

    // Each delivered trigger is stored once per working member, and each of them saw it.
    const shown = events.flatMap((e) => (e.type === 'script.shown' ? [e] : []));
    for (const t of delivered) {
      expect(
        shown.some(
          (s) => s.payload.triggerId === t.payload.triggerId && s.sessionId === t.sessionId,
        ),
      ).toBe(true);
    }
    const closed = new Set(
      events.flatMap((e) =>
        e.type === 'script.closed' ? [`${e.sessionId}:${e.payload.triggerId}`] : [],
      ),
    );
    for (const s of shown) expect(closed.has(`${s.sessionId}:${s.payload.triggerId}`)).toBe(true);
    expect(events.some((e) => e.type === 'chat.message')).toBe(true);
  });

  it('is the same on every run', () => {
    const again = buildPairsDemo({ researcherId: newId(), tasks, run, now: NOW });
    const shape = (d: PairsDemo): unknown =>
      d.events.map((e) => [e.type, e.clientMono, e.clientTs]);
    expect(shape(again)).toEqual(shape(demo));
  });
});

describe('insertPairsDemo', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await startTestApp();
  });
  afterAll(async () => {
    await app.close();
  });

  it('shows the pairs on the researcher pages, and is removed with the synthetic data', async () => {
    const { cookie, researcher } = await app.login('admin');
    const c = app.database.collections;
    await insertPairsDemo(
      c,
      buildPairsDemo({ researcherId: researcher._id, tasks, run, now: NOW }),
    );
    const study = await c.studies.findOne({ joinCode: PAIRS_JOIN_CODE });
    const id = study?._id ?? '';

    const list = GroupListResponse.parse(
      (await app.request('GET', `/api/studies/${id}/groups`, { cookie })).body,
    );
    expect(list.groups).toHaveLength(9);
    const page = (await app.request('GET', `/api/studies/${id}/groups/G001`, { cookie }))
      .body as GroupEventsResponse;
    expect(page.summary).toHaveLength(2);
    expect(page.summary.reduce((n, s) => n + s.charsTyped, 0)).toBeGreaterThan(0);

    const quality = QualityResponse.parse(
      (await app.request('GET', `/api/studies/${id}/quality`, { cookie })).body,
    );
    expect(quality.sessions.filter((s) => s.flags.includes('started_alone'))).toHaveLength(1);
    expect(quality.sessions.filter((s) => s.flags.includes('events_lost'))).toEqual([]);
    expect((await app.request('GET', `/api/studies/${id}/export`, { cookie })).status).toBe(200);

    // Someone tries the demo: the next code and the next group code follow on.
    const join = await app.request('POST', '/api/participants', {
      body: { joinCode: PAIRS_JOIN_CODE, consentVersion: 1, choices: {} },
    });
    expect(join.body).toMatchObject({ code: 'P020' });

    await removeSynthetic(c);
    expect(await c.groups.countDocuments()).toBe(0);
    expect(await c.events.countDocuments()).toBe(0);
    expect(await c.counters.countDocuments()).toBe(0);
  });
});
