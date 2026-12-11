import type { EventBatchResponse, JoinResponse } from '@tunnelma/shared';
import {
  ApiError,
  DEFAULT_CONSENT_TEXT,
  JoinInfo,
  StartSessionResponse,
  StudyResponse,
  TimeResponse,
} from '@tunnelma/shared';
import { sampleEvent } from '@tunnelma/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { TestApp } from '../test/app';
import { startTestApp } from '../test/app';

let app: TestApp;
let cookie: string;
beforeAll(async () => {
  app = await startTestApp();
  ({ cookie } = await app.login('researcher'));
});
afterAll(() => app.close());

const client = {
  browser: 'Chrome 142',
  os: 'macOS',
  viewportWidth: 1440,
  viewportHeight: 900,
  timezoneOffsetMin: -120,
  language: 'fi-FI',
};
const code = (body: unknown) => ApiError.parse(body).error.code;

async function openStudy(status: 'active' | 'draft' = 'active') {
  const created = await app.request('POST', '/api/studies', {
    cookie,
    body: {
      title: 'Study',
      mode: 'course',
      consentText: DEFAULT_CONSENT_TEXT,
      taskIds: ['py-loops', 'py-lists'],
    },
  });
  const study = StudyResponse.parse(created.body).study;
  if (status === 'active') {
    await app.request('PATCH', `/api/studies/${study.id}`, { cookie, body: { status } });
  }
  return study;
}

async function joinStudy(joinCode: string): Promise<JoinResponse> {
  const res = await app.request('POST', '/api/participants', {
    body: { joinCode, consentVersion: 1, choices: {} },
  });
  expect(res.status).toBe(201);
  return res.body as JoinResponse;
}

async function start(token: string) {
  const res = await app.request('POST', '/api/sessions', { token, body: { client } });
  return { status: res.status, body: StartSessionResponse.parse(res.body) };
}

async function send(token: string, events: unknown[]) {
  const res = await app.request('POST', '/api/events', { token, body: { events } });
  expect(res.status).toBe(200);
  return res.body as EventBatchResponse;
}

describe('joining', () => {
  it('shows the current consent text of an open study, by code in any case', async () => {
    const study = await openStudy();
    const res = await app.request('GET', `/api/join/${study.joinCode.toLowerCase()}`);
    expect(JoinInfo.parse(res.body)).toEqual({
      studyId: study.id,
      title: 'Study',
      mode: 'course',
      consent: { version: 1, text: DEFAULT_CONSENT_TEXT },
      signals: [],
    });
  });

  it('treats drafts like unknown codes', async () => {
    const draft = await openStudy('draft');
    const res = await app.request('GET', `/api/join/${draft.joinCode}`);
    expect([res.status, code(res.body)]).toEqual([404, 'unknown_code']);
  });

  it('numbers participants and stores the consent with the text hash', async () => {
    const study = await openStudy();
    const first = await joinStudy(study.joinCode);
    const second = await joinStudy(study.joinCode);
    expect([first.code, second.code]).toEqual(['P001', 'P002']);
    const consent = await app.database.collections.consents.findOne({
      participantId: first.participantId,
    });
    expect(consent).toMatchObject({ version: 1, sha256: study.consentVersions[0]?.sha256 });
    const stored = await app.database.collections.participants.findOne({
      _id: first.participantId,
    });
    expect(stored?.tokenHash).not.toBe(first.token);
  });

  it('refuses an outdated consent version and choices the study does not offer', async () => {
    const study = await openStudy();
    const stale = await app.request('POST', '/api/participants', {
      body: { joinCode: study.joinCode, consentVersion: 2, choices: {} },
    });
    expect([stale.status, code(stale.body)]).toEqual([409, 'consent_changed']);
    const webcam = await app.request('POST', '/api/participants', {
      body: { joinCode: study.joinCode, consentVersion: 1, choices: { face: true } },
    });
    expect([webcam.status, code(webcam.body)]).toEqual([400, 'invalid_choices']);
  });
});

describe('sessions', () => {
  it('needs a participant token', async () => {
    const res = await app.request('POST', '/api/sessions', { body: { client } });
    expect([res.status, code(res.body)]).toEqual([401, 'unknown_participant']);
  });

  it('starts a session with the tasks (without solutions), then resumes it', async () => {
    const study = await openStudy();
    const { token } = await joinStudy(study.joinCode);
    const first = await start(token);
    expect(first.status).toBe(201);
    expect(first.body.resumed).toBe(false);
    expect(first.body.tasks.map((t) => t.id)).toEqual(['py-loops', 'py-lists']);
    expect(first.body.session.tasks.map((t) => t.version)).toEqual(
      first.body.tasks.map((t) => t.version),
    );
    expect(JSON.stringify(first.body)).not.toContain('solution');
    expect(first.body.participantCode).toBe('P001');

    const again = await start(token);
    expect([again.status, again.body.resumed]).toEqual([200, true]);
    expect(again.body.session.id).toBe(first.body.session.id);
  });

  it('ends a session once, and the next start is session 2', async () => {
    const study = await openStudy();
    const { token } = await joinStudy(study.joinCode);
    const { body } = await start(token);
    const path = `/api/sessions/${body.session.id}/end`;
    const ended = await app.request('POST', path, { token, body: { reason: 'finished' } });
    expect(ended.body).toMatchObject({ session: { status: 'ended', endReason: 'finished' } });
    const repeated = await app.request('POST', path, { token, body: { reason: 'left' } });
    expect(repeated.body).toMatchObject({ session: { endReason: 'finished' } });
    expect((await start(token)).body.session.index).toBe(2);
  });

  it('closes a silent session with reason timeout before starting a new one', async () => {
    const study = await openStudy();
    const { token } = await joinStudy(study.joinCode);
    const { body } = await start(token);
    const lastSeenAt = new Date(Date.now() - 3 * 3_600_000);
    await app.database.collections.sessions.updateOne(
      { _id: body.session.id },
      { $set: { lastSeenAt } },
    );
    const next = await start(token);
    expect(next.body.session.id).not.toBe(body.session.id);
    const old = await app.database.collections.sessions.findOne({ _id: body.session.id });
    expect(old).toMatchObject({ status: 'ended', endReason: 'timeout', endedAt: lastSeenAt });
  });

  it('refuses to start when the study is closed, and refuses withdrawn participants', async () => {
    const study = await openStudy();
    const first = await joinStudy(study.joinCode);
    const second = await joinStudy(study.joinCode);
    await app.database.collections.participants.updateOne(
      { _id: second.participantId },
      { $set: { withdrawnAt: new Date() } },
    );
    const withdrawn = await app.request('POST', '/api/sessions', {
      token: second.token,
      body: { client },
    });
    expect([withdrawn.status, code(withdrawn.body)]).toEqual([410, 'withdrawn']);
    await app.request('PATCH', `/api/studies/${study.id}`, { cookie, body: { status: 'closed' } });
    const closed = await app.request('POST', '/api/sessions', {
      token: first.token,
      body: { client },
    });
    expect([closed.status, code(closed.body)]).toEqual([409, 'study_closed']);
  });
});

describe('POST /api/events', () => {
  it('stores events once, reports each one, and refuses other people’s sessions', async () => {
    const study = await openStudy();
    const alice = await joinStudy(study.joinCode);
    const bob = await joinStudy(study.joinCode);
    const aliceSession = (await start(alice.token)).body.session;
    const bobSession = (await start(bob.token)).body.session;
    const ids = {
      studyId: study.id,
      sessionId: aliceSession.id,
      participantId: alice.participantId,
    };
    const run = sampleEvent('code.run', ids);
    const snapshot = sampleEvent('code.snapshot', ids);

    const first = await send(alice.token, [run, snapshot, { nonsense: true }]);
    expect(first).toMatchObject({ accepted: 2, duplicates: 0, rejected: 1 });
    expect(first.results.map((r) => r.status)).toEqual(['accepted', 'accepted', 'rejected']);

    const retry = await send(alice.token, [run, run]);
    expect(retry).toMatchObject({ accepted: 0, duplicates: 2 });

    const stolen = sampleEvent('page.state', { ...ids, sessionId: bobSession.id });
    expect((await send(alice.token, [stolen])).results[0]?.reason).toBe('wrong_session');

    const stored = await app.database.collections.events
      .find({ sessionId: aliceSession.id })
      .toArray();
    expect(stored.map((e) => e._id).sort()).toEqual([run.eventId, snapshot.eventId].sort());
    expect(stored[0]?.serverTs).toBeInstanceOf(Date);
  });

  it('refuses biometric events in course mode', async () => {
    const study = await openStudy();
    const { token, participantId } = await joinStudy(study.joinCode);
    const session = (await start(token)).body.session;
    const event = {
      ...sampleEvent('page.state', { studyId: study.id, sessionId: session.id, participantId }),
      type: 'signal.face',
    };
    const res = await send(token, [event]);
    expect(res.results[0]).toMatchObject({ status: 'rejected', reason: 'biometric_not_allowed' });
    expect(await app.database.collections.events.countDocuments({ sessionId: session.id })).toBe(0);
  });
});

describe('GET /api/time', () => {
  it('returns the server time in ms', async () => {
    const before = Date.now();
    const { serverTime } = TimeResponse.parse((await app.request('GET', '/api/time')).body);
    expect(serverTime).toBeGreaterThanOrEqual(before - 5);
    expect(serverTime).toBeLessThanOrEqual(Date.now() + 5);
  });
});
