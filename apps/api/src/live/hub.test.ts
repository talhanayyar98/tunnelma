import type { PayloadOf, SharedRun } from '@tunnelma/shared';
import {
  ConditionListResponse,
  DEFAULT_COLLABORATION,
  DEFAULT_CONSENT_TEXT,
  JoinResponse,
  LIVE_CLOSE,
  newId,
  StartSessionResponse,
  StudyResponse,
} from '@tunnelma/shared';
import type { Filter } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { EventDoc } from '../db';
import type { TestApp } from '../test/app';
import { startTestApp } from '../test/app';
import { TestLiveClient } from '../test/live-client';
import { applyChanges } from './recorder';

let app: TestApp;
let cookie: string;
let setId: string;
const clients: TestLiveClient[] = [];

beforeAll(async () => {
  app = await startTestApp({ live: true });
  ({ cookie } = await app.login('researcher'));
  setId = await app.taskSet(cookie, ['py-variables', 'py-loops']);
});
afterAll(async () => {
  await Promise.all(clients.map((c) => c.close()));
  await app.close();
});

const browser = {
  browser: 'Firefox 145',
  os: 'Linux',
  viewportWidth: 1280,
  viewportHeight: 800,
  timezoneOffsetMin: -120,
  language: 'en-GB',
};

/** An open study whose one condition has the given group size. */
async function openStudy(groupSize: number): Promise<{ id: string; joinCode: string }> {
  const created = await app.request('POST', '/api/studies', {
    cookie,
    body: {
      title: `Groups of ${String(groupSize)} ${newId()}`,
      mode: 'course',
      consentText: DEFAULT_CONSENT_TEXT,
      schedule: [{ title: 'Session 1', taskSetId: setId, opensAt: null, minGapHours: null }],
    },
  });
  const study = StudyResponse.parse(created.body).study;
  const [condition] = ConditionListResponse.parse(
    (await app.request('GET', `/api/studies/${study.id}/conditions`, { cookie })).body,
  ).conditions;
  const patched = await app.request('PATCH', `/api/conditions/${condition?.id ?? ''}`, {
    cookie,
    body: { groupSize, collaboration: DEFAULT_COLLABORATION },
  });
  expect(patched.status).toBe(200);
  const opened = await app.request('PATCH', `/api/studies/${study.id}`, {
    cookie,
    body: { status: 'active' },
  });
  expect(opened.status).toBe(200);
  return study;
}

/** A participant who joined and started a session. */
async function participant(study: { joinCode: string }) {
  const joined = JoinResponse.parse(
    (
      await app.request('POST', '/api/participants', {
        body: { joinCode: study.joinCode, consentVersion: 1, choices: {} },
      })
    ).body,
  );
  const start = StartSessionResponse.parse(
    (await app.request('POST', '/api/sessions', { token: joined.token, body: { client: browser } }))
      .body,
  );
  return { token: joined.token, id: joined.participantId, session: start.session, start };
}

async function connect(p: { token: string; session: { id: string } }): Promise<TestLiveClient> {
  const client = await TestLiveClient.connect(app.wsUrl, {
    token: p.token,
    sessionId: p.session.id,
  });
  clients.push(client);
  return client;
}

/** Reads until the check holds or a few seconds pass. Rooms write a moment after they reply. */
async function eventually<T>(read: () => Promise<T>, check: (value: T) => boolean): Promise<T> {
  const deadline = Date.now() + 5_000;
  for (;;) {
    const value = await read();
    if (check(value) || Date.now() > deadline) return value;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** Waits until the stored events match. Rooms store events a moment after they happen. */
async function eventsOf(filter: Filter<EventDoc>, count: number) {
  return eventually(
    () => app.database.collections.events.find(filter).sort({ _id: 1 }).toArray(),
    (events) => events.length >= count,
  );
}

describe('logging in on the live connection', () => {
  it('refuses a first message that is not hello, an unknown token and another’s session', async () => {
    const study = await openStudy(2);
    const a = await participant(study);
    const b = await participant(study);

    const binary = await TestLiveClient.connect(app.wsUrl, null);
    binary.sendRaw(new Uint8Array([0, 0]));
    expect((await binary.closed).code).toBe(LIVE_CLOSE.badHello);

    const unknown = await TestLiveClient.connect(app.wsUrl, {
      token: 'x'.repeat(43),
      sessionId: a.session.id,
    });
    expect((await unknown.closed).code).toBe(LIVE_CLOSE.unknownParticipant);

    const other = await TestLiveClient.connect(app.wsUrl, {
      token: a.token,
      sessionId: b.session.id,
    });
    expect((await other.closed).code).toBe(LIVE_CLOSE.unknownParticipant);
  });

  it('refuses a solo session', async () => {
    const solo = await participant(await openStudy(1));
    expect(solo.start.groupSize).toBe(1);
    expect(solo.session.groupState).toBeNull();
    const client = await connect(solo);
    expect((await client.closed).code).toBe(LIVE_CLOSE.notGroupSession);
  });
});

describe('a group of two', () => {
  it('forms in the waiting room, edits one document and records who typed what', async () => {
    const c = app.database.collections;
    const study = await openStudy(2);
    const a = await participant(study);
    const b = await participant(study);
    expect(a.start.groupSize).toBe(2);
    expect(a.session.groupState).toBe('waiting');

    const ca = await connect(a);
    const waiting = await ca.next('waiting');
    expect(waiting).toMatchObject({ waiting: 1, size: 2 });

    const cb = await connect(b);
    const [ga, gb] = await Promise.all([ca.next('group'), cb.next('group')]);
    expect(ga.group.members.map((m) => [m.participantId, m.label])).toEqual([
      [a.id, 'Violet'],
      [b.id, 'Amber'],
    ]);
    expect(gb.group.you).toBe(b.id);
    expect(ga.group.id).toBe(gb.group.id);

    const group = await c.groups.findOne({ _id: ga.group.id });
    expect(group).toMatchObject({ code: 'G001', formation: 'random', position: 0 });
    const sessions = await c.sessions.find({ groupId: ga.group.id }).toArray();
    expect(sessions.map((s) => s.groupState)).toEqual(['grouped', 'grouped']);
    const formed = await eventsOf({ type: 'group.formed', groupId: ga.group.id }, 2);
    expect(formed.map((e) => e.participantId).sort()).toEqual([a.id, b.id].sort());

    // Both get the starter code from the server.
    const starter = await eventsOf({ type: 'code.snapshot', sessionId: a.session.id }, 1);
    const starterCode = (starter[0]?.payload as PayloadOf<'code.snapshot'>).code;
    await ca.until(() => ca.text('py-variables').toJSON() === starterCode, 'the starter code');
    await cb.until(() => cb.text('py-variables').toJSON() === starterCode, 'the starter code');

    // Each types; each sees the other's line.
    ca.text('py-variables').insert(0, '# from a\n');
    await cb.until(() => cb.text('py-variables').toJSON().startsWith('# from a\n'), 'a’s line');
    cb.text('py-variables').insert(cb.text('py-variables').length, '# from b\n');
    await ca.until(() => ca.text('py-variables').toJSON().endsWith('# from b\n'), 'b’s line');
    const shared = ca.text('py-variables').toJSON();

    // Asking to run records the edits so far and gives the version.
    const runId = newId();
    ca.send({ type: 'run.request', runId, taskId: 'py-variables', confirmed: false });
    const allowed = await ca.next('run.allowed');
    expect(allowed).toMatchObject({ runId, docVersion: 2 });

    const edits = await eventsOf({ type: 'code.edit', groupId: ga.group.id }, 2);
    expect(edits.map((e) => [e.participantId, e.sessionId, e.source])).toEqual([
      [a.id, a.session.id, 'server'],
      [b.id, b.session.id, 'server'],
    ]);
    const payloads = edits.map((e) => e.payload as PayloadOf<'code.edit'>);
    expect(payloads.map((p) => p.docVersion)).toEqual([1, 2]);
    expect(payloads.reduce((code, p) => applyChanges(code, p.changes), starterCode)).toBe(shared);
  });
});

describe('chat, runs and tasks', () => {
  async function pair() {
    const study = await openStudy(2);
    const a = await participant(study);
    const b = await participant(study);
    const ca = await connect(a);
    const cb = await connect(b);
    const { group } = await ca.next('group');
    await cb.next('group');
    return { a, b, ca, cb, groupId: group.id };
  }

  it('passes on chat, stores it for the sender, and shows the history on reconnecting', async () => {
    const { a, b, ca, cb } = await pair();
    const messageId = newId();
    ca.send({ type: 'chat.send', messageId, taskId: 'py-variables', text: ' Shall I type? ' });
    const before = cb.messages.length;
    await cb.until(
      () => cb.messages.slice(before).some((m) => m.type === 'chat' && m.lines.length === 1),
      'the chat line',
    );
    const [stored] = await eventsOf({ type: 'chat.message', sessionId: a.session.id }, 1);
    expect(stored).toMatchObject({
      _id: messageId,
      participantId: a.id,
      source: 'server',
      payload: { messageId, taskId: 'py-variables', text: 'Shall I type?' },
    });
    // The same message again is not stored twice.
    ca.send({ type: 'chat.send', messageId, taskId: 'py-variables', text: 'Shall I type?' });

    await cb.close();
    const again = await connect(b);
    const history = await again.next('chat');
    expect(history.lines.map((l) => [l.participantId, l.text])).toEqual([[a.id, 'Shall I type?']]);
  });

  it('shows a run to the others and solves the task for the group', async () => {
    const { a, cb, ca, groupId } = await pair();
    const run: SharedRun = {
      runId: newId(),
      taskId: 'py-variables',
      status: 'ok',
      durationMs: 12,
      stdout: '1440\n',
      stderr: '',
      error: null,
      tests: [{ name: 'test_minutes', passed: true }],
    };
    ca.send({ type: 'run.result', run });
    const seen = await cb.next('run.result');
    expect(seen).toMatchObject({ by: a.id, solved: true, run: { stdout: '1440\n' } });
    const group = await eventually(
      () => app.database.collections.groups.findOne({ _id: groupId }),
      (g) => g?.solved.length === 1,
    );
    expect(group?.solved).toEqual(['py-variables']);
  });

  it('moves the whole group to another task', async () => {
    const { b, ca, cb, groupId } = await pair();
    cb.send({ type: 'task.goto', position: 1 });
    expect(await ca.next('task')).toEqual({ type: 'task', position: 1, by: b.id });
    await cb.next('task');
    const group = await eventually(
      () => app.database.collections.groups.findOne({ _id: groupId }),
      (g) => g?.position === 1,
    );
    expect(group?.position).toBe(1);
    const opened = await eventsOf(
      { type: 'code.snapshot', groupId, 'payload.taskId': 'py-loops' },
      2,
    );
    expect(opened).toHaveLength(2);
  });
});

describe('a restart', () => {
  it('keeps the shared document and its versions', async () => {
    const study = await openStudy(2);
    const a = await participant(study);
    const b = await participant(study);
    const ca = await connect(a);
    await connect(b);
    await ca.next('group');
    await ca.until(() => ca.text('py-variables').length > 0, 'the starter code');
    ca.text('py-variables').insert(0, '# kept\n');
    const code = ca.text('py-variables').toJSON();
    // Give the edit time to reach the server before the restart.
    await new Promise((resolve) => setTimeout(resolve, 100));

    await app.restartLive();
    const fresh = await connect(a);
    await fresh.next('group');
    await fresh.until(() => fresh.text('py-variables').toJSON() === code, 'the saved code');
    fresh.send({ type: 'run.request', runId: newId(), taskId: 'py-variables', confirmed: false });
    expect((await fresh.next('run.allowed')).docVersion).toBe(1);
  });
});

describe('leaving', () => {
  it('closes a withdrawn member’s connection and ends the group after the last member', async () => {
    const study = await openStudy(2);
    const a = await participant(study);
    const b = await participant(study);
    const ca = await connect(a);
    const cb = await connect(b);
    const { group } = await ca.next('group');
    await cb.next('group');

    const from = ca.messages.length;
    expect(
      (await app.request('POST', '/api/participants/me/withdraw', { token: b.token })).status,
    ).toBe(200);
    expect((await cb.closed).code).toBe(LIVE_CLOSE.withdrawn);
    await ca.until(
      () =>
        ca.messages
          .slice(from)
          .some(
            (m) =>
              m.type === 'members' && m.members.some((x) => x.participantId === b.id && x.finished),
          ),
      'b finished',
    );

    const ended = await app.request('POST', `/api/sessions/${a.session.id}/end`, {
      token: a.token,
      body: { reason: 'left' },
    });
    expect(ended.status).toBe(200);
    expect((await ca.closed).code).toBe(LIVE_CLOSE.sessionEnded);
    const stored = await eventually(
      () => app.database.collections.groups.findOne({ _id: group.id }),
      (g) => g?.endedAt != null,
    );
    expect(stored?.endedAt).toBeInstanceOf(Date);
  });
});

describe('starting alone', () => {
  it('is possible only after the wait limit', async () => {
    let now = new Date('2026-12-12T10:00:00.000Z');
    const timed = await startTestApp({ live: true, now: () => now });
    try {
      const login = await timed.login('researcher');
      const set = await timed.taskSet(login.cookie, ['py-variables']);
      const created = await timed.request('POST', '/api/studies', {
        cookie: login.cookie,
        body: {
          title: 'Waiting alone',
          mode: 'course',
          consentText: DEFAULT_CONSENT_TEXT,
          schedule: [{ title: 'Session 1', taskSetId: set, opensAt: null, minGapHours: null }],
          grouping: { method: 'random', waitMinutes: 5 },
        },
      });
      const study = StudyResponse.parse(created.body).study;
      const [condition] = ConditionListResponse.parse(
        (
          await timed.request('GET', `/api/studies/${study.id}/conditions`, {
            cookie: login.cookie,
          })
        ).body,
      ).conditions;
      await timed.request('PATCH', `/api/conditions/${condition?.id ?? ''}`, {
        cookie: login.cookie,
        body: { groupSize: 2 },
      });
      await timed.request('PATCH', `/api/studies/${study.id}`, {
        cookie: login.cookie,
        body: { status: 'active' },
      });
      const joined = JoinResponse.parse(
        (
          await timed.request('POST', '/api/participants', {
            body: { joinCode: study.joinCode, consentVersion: 1, choices: {} },
          })
        ).body,
      );
      const start = StartSessionResponse.parse(
        (
          await timed.request('POST', '/api/sessions', {
            token: joined.token,
            body: { client: browser },
          })
        ).body,
      );
      const client = await TestLiveClient.connect(timed.wsUrl, {
        token: joined.token,
        sessionId: start.session.id,
      });
      const waiting = await client.next('waiting');
      expect(waiting).toMatchObject({
        aloneFrom: '2026-12-12T10:05:00.000Z',
        now: '2026-12-12T10:00:00.000Z',
      });

      client.send({ type: 'alone' });
      await new Promise((resolve) => setTimeout(resolve, 100));
      const still = await timed.database.collections.sessions.findOne({ _id: start.session.id });
      expect(still?.groupState).toBe('waiting');

      now = new Date('2026-12-12T10:05:00.000Z');
      client.send({ type: 'alone' });
      await client.next('alone');
      expect((await client.closed).code).toBe(1000);
      const alone = await timed.database.collections.sessions.findOne({ _id: start.session.id });
      expect(alone?.groupState).toBe('alone');
    } finally {
      await timed.close();
    }
  });
});
