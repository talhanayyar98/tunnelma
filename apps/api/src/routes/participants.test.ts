import type { EventBatchResponse, JoinResponse, ScheduledSessionInput } from '@tunnelma/shared';
import {
  ApiError,
  ConditionListResponse,
  ConditionResponse,
  CreateParticipantsResponse,
  DEFAULT_CONSENT_TEXT,
  DEFAULT_SUPPORT,
  JoinInfo,
  JoinResponse as JoinResponseSchema,
  ParticipantListResponse,
  PersonalCode,
  PersonalLoginResponse,
  ProgressResponse,
  StartSessionResponse,
  StudyResponse,
  TimeResponse,
} from '@tunnelma/shared';
import { sampleEvent } from '@tunnelma/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { LIMITS } from '../limits';
import type { TestApp } from '../test/app';
import { startTestApp } from '../test/app';

let app: TestApp;
let cookie: string;
let setId: string;
beforeAll(async () => {
  app = await startTestApp();
  ({ cookie } = await app.login('researcher'));
  setId = await app.taskSet(cookie, ['py-loops', 'py-lists']);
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

interface StudyOptions {
  status?: 'active' | 'draft';
  mode?: 'course' | 'lab';
  language?: 'en' | 'fi';
  signals?: { mouse: boolean; face: boolean; faceBlendshapes: boolean };
  sessions?: Partial<ScheduledSessionInput>[];
  assignment?: { method: 'random' | 'block' | 'manual'; blockSize: number | null };
  conditions?: string[];
}

/** A study with the given sessions (each using the test task set) and extra conditions. */
async function openStudy(options: StudyOptions = {}) {
  const created = await app.request('POST', '/api/studies', {
    cookie,
    body: {
      title: 'Study',
      mode: options.mode ?? 'course',
      ...(options.language && { language: options.language }),
      ...(options.signals && { signals: options.signals }),
      consentText: DEFAULT_CONSENT_TEXT,
      schedule: (options.sessions ?? [{}]).map((s, i) => ({
        title: `Session ${String(i + 1)}`,
        taskSetId: setId,
        opensAt: null,
        minGapHours: null,
        ...s,
      })),
      ...(options.assignment && { assignment: options.assignment }),
    },
  });
  const study = StudyResponse.parse(created.body).study;
  for (const name of options.conditions ?? []) {
    const res = await app.request('POST', `/api/studies/${study.id}/conditions`, {
      cookie,
      body: { name, support: DEFAULT_SUPPORT },
    });
    ConditionResponse.parse(res.body);
  }
  if ((options.status ?? 'active') === 'active') {
    const res = await app.request('PATCH', `/api/studies/${study.id}`, {
      cookie,
      body: { status: 'active' },
    });
    expect(res.status).toBe(200);
  }
  return study;
}

async function conditionsOf(studyId: string) {
  const res = await app.request('GET', `/api/studies/${studyId}/conditions`, { cookie });
  return ConditionListResponse.parse(res.body).conditions;
}

async function makeCodes(studyId: string, body: object) {
  const res = await app.request('POST', `/api/studies/${studyId}/participants`, { cookie, body });
  expect(res.status).toBe(201);
  return CreateParticipantsResponse.parse(res.body).participants;
}

async function loginWith(personalCode: string) {
  const res = await app.request('POST', '/api/participants/login', { body: { personalCode } });
  return { status: res.status, body: res.body };
}

async function progress(token: string) {
  const res = await app.request('GET', '/api/participants/me', { token });
  expect(res.status).toBe(200);
  return ProgressResponse.parse(res.body);
}

async function joinStudy(
  joinCode: string,
  choices: { mouse?: boolean; face?: boolean } = {},
): Promise<JoinResponse> {
  const res = await app.request('POST', '/api/participants', {
    body: { joinCode, consentVersion: 1, choices },
  });
  expect(res.status).toBe(201);
  return JoinResponseSchema.parse(res.body);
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
      studySlug: study.slug,
      title: 'Study',
      mode: 'course',
      language: 'en',
      consent: { version: 1, text: DEFAULT_CONSENT_TEXT },
      signals: [],
      sessions: 1,
      groupWork: false,
      generatedHints: null,
    });
  });

  it('tells the participant’s browser the study’s language, from joining to the session', async () => {
    const study = await openStudy({ language: 'fi' });
    const info = JoinInfo.parse((await app.request('GET', `/api/join/${study.joinCode}`)).body);
    expect(info.language).toBe('fi');
    const joined = await joinStudy(study.joinCode);
    expect(joined.language).toBe('fi');
    expect((await progress(joined.token)).study.language).toBe('fi');
    expect((await start(joined.token)).body.study.language).toBe('fi');
    if (!joined.personalCode) throw new Error('no personal code');
    const again = PersonalLoginResponse.parse((await loginWith(joined.personalCode)).body);
    expect(again).toMatchObject({ status: 'joined', language: 'fi' });
  });

  it('treats drafts like unknown codes', async () => {
    const draft = await openStudy({ status: 'draft' });
    const res = await app.request('GET', `/api/join/${draft.joinCode}`);
    expect([res.status, code(res.body)]).toEqual([404, 'unknown_code']);
  });

  it('numbers participants, assigns them, and stores the consent with the text hash', async () => {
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
    expect(stored).toMatchObject({
      conditionId: (await conditionsOf(study.id))[0]?.id,
      assignment: { method: 'block', block: 1 },
      isTest: false,
    });
    // Only hashes are kept: of the token, and of the personal code to come back with.
    expect(PersonalCode.safeParse(first.personalCode).success).toBe(true);
    expect(stored?.tokenHashes).toHaveLength(1);
    expect(JSON.stringify(stored)).not.toContain(first.token);
    expect(JSON.stringify(stored)).not.toContain(first.personalCode?.replace('-', '') ?? '?');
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

  it('ends a session once; the next start is session 2, and after the last one none', async () => {
    const study = await openStudy({ sessions: [{}, {}] });
    const { token } = await joinStudy(study.joinCode);
    const { body } = await start(token);
    expect(body.scheduled).toEqual({ title: 'Session 1', count: 2 });
    const path = `/api/sessions/${body.session.id}/end`;
    const ended = await app.request('POST', path, { token, body: { reason: 'finished' } });
    expect(ended.body).toMatchObject({ session: { status: 'ended', endReason: 'finished' } });
    const repeated = await app.request('POST', path, { token, body: { reason: 'left' } });
    expect(repeated.body).toMatchObject({ session: { endReason: 'finished' } });

    const second = (await start(token)).body.session;
    expect([second.index, second.attempt]).toEqual([2, 1]);
    await app.request('POST', `/api/sessions/${second.id}/end`, {
      token,
      body: { reason: 'left' },
    });
    const done = await app.request('POST', '/api/sessions', { token, body: { client } });
    expect([done.status, code(done.body)]).toEqual([409, 'all_sessions_done']);
    expect((await progress(token)).sessions.map((s) => s.state)).toEqual(['done', 'done']);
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
    expect([next.body.session.index, next.body.session.attempt]).toEqual([1, 2]);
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

describe('coming back', () => {
  it('logs in with the personal code in another browser, keeping both', async () => {
    const study = await openStudy({ sessions: [{}, {}] });
    const joined = await joinStudy(study.joinCode);
    const again = await loginWith((joined.personalCode ?? '').toLowerCase().replace('-', ' '));
    const body = PersonalLoginResponse.parse(again.body);
    if (body.status !== 'joined') throw new Error('Expected a token');
    expect(body).toMatchObject({ participantId: joined.participantId, code: 'P001' });
    expect(body.token).not.toBe(joined.token);
    expect((await start(body.token)).status).toBe(201);
    expect((await start(joined.token)).body.resumed).toBe(true);
  });

  it('refuses unknown codes, and pauses an address after too many', async () => {
    // Its own app: the pause would also stop the other tests' logins from this address.
    const other = await startTestApp();
    try {
      const login = (personalCode: string) =>
        other.request('POST', '/api/participants/login', { body: { personalCode } });
      const unknown = await login('AAAA-AAAA');
      expect([unknown.status, code(unknown.body)]).toEqual([404, 'unknown_code']);
      expect((await login('nope')).status).toBe(400);
      let last = unknown;
      for (let i = 0; i < LIMITS.codes.max; i += 1) last = await login('BBBB-BBBB');
      expect([last.status, code(last.body)]).toEqual([429, 'too_many_attempts']);
    } finally {
      await other.close();
    }
  });

  it('shows progress through the schedule, and waits for the gap before the next session', async () => {
    const study = await openStudy({ sessions: [{}, { minGapHours: 24 }] });
    const { token } = await joinStudy(study.joinCode);
    expect((await progress(token)).sessions.map((s) => s.state)).toEqual(['open', 'later']);
    const { body } = await start(token);
    expect((await progress(token)).sessions.map((s) => s.state)).toEqual(['active', 'later']);
    await app.request('POST', `/api/sessions/${body.session.id}/end`, {
      token,
      body: { reason: 'finished' },
    });
    const waiting = await progress(token);
    expect(waiting.sessions[1]?.state).toBe('waiting');
    expect(Date.parse(waiting.sessions[1]?.opensAt ?? '')).toBeGreaterThan(
      Date.now() + 23 * 3_600_000,
    );
    const early = await app.request('POST', '/api/sessions', { token, body: { client } });
    expect([early.status, code(early.body)]).toEqual([409, 'session_not_open']);
  });
});

describe('codes made in advance', () => {
  it('are test codes that join after consent, drawn from their own blocks and skipping gaps', async () => {
    const study = await openStudy({ sessions: [{}, { minGapHours: 48 }], conditions: ['Hints'] });
    const codes = await makeCodes(study.id, { count: 2, isTest: true });
    expect(codes.map((c) => [c.code, c.conditionId, c.isTest])).toEqual([
      ['T001', null, true],
      ['T002', null, true],
    ]);
    const [first] = codes;
    if (!first) throw new Error('No code');

    const before = PersonalLoginResponse.parse((await loginWith(first.personalCode)).body);
    expect(before).toMatchObject({
      status: 'consent_needed',
      join: { studyId: study.id, sessions: 2 },
    });

    const res = await app.request('POST', '/api/participants', {
      body: { personalCode: first.personalCode, consentVersion: 1, choices: {} },
    });
    const joined = JoinResponseSchema.parse(res.body);
    expect(joined).toMatchObject({ code: 'T001', personalCode: null });
    const twice = await app.request('POST', '/api/participants', {
      body: { personalCode: first.personalCode, consentVersion: 1, choices: {} },
    });
    expect([twice.status, code(twice.body)]).toEqual([409, 'already_joined']);

    const stored = await app.database.collections.participants.findOne({ _id: first.id });
    expect(stored?.assignment).toMatchObject({ method: 'block', block: 1 });
    const allocations = await app.database.collections.allocations
      .find({ studyId: study.id })
      .toArray();
    expect(allocations.map((a) => a.pool)).toEqual(['test']);

    // Test participants skip the 48-hour gap.
    const { body } = await start(joined.token);
    await app.request('POST', `/api/sessions/${body.session.id}/end`, {
      token: joined.token,
      body: { reason: 'finished' },
    });
    expect((await start(joined.token)).body.session.index).toBe(2);
  });

  it('carry their condition with manual assignment, where the study code does not work', async () => {
    const study = await openStudy({
      assignment: { method: 'manual', blockSize: null },
      conditions: ['Hints'],
    });
    const join = await app.request('GET', `/api/join/${study.joinCode}`);
    expect([join.status, code(join.body)]).toEqual([409, 'personal_code_needed']);
    const missing = await app.request('POST', `/api/studies/${study.id}/participants`, {
      cookie,
      body: { count: 1, isTest: false },
    });
    expect([missing.status, code(missing.body)]).toEqual([400, 'condition_needed']);

    const hints = (await conditionsOf(study.id))[1];
    const [made] = await makeCodes(study.id, { count: 1, isTest: false, conditionId: hints?.id });
    expect(made).toMatchObject({ code: 'P001', conditionId: hints?.id });
    const res = await app.request('POST', '/api/participants', {
      body: { personalCode: made?.personalCode, consentVersion: 1, choices: {} },
    });
    const { token } = JoinResponseSchema.parse(res.body);
    expect((await start(token)).body.session.conditionId).toBe(hints?.id);

    const list = ParticipantListResponse.parse(
      (await app.request('GET', `/api/studies/${study.id}/participants`, { cookie })).body,
    );
    expect(list.participants).toMatchObject([
      { code: 'P001', conditionId: hints?.id, consentVersion: 1, sessionsDone: 0 },
    ]);
  });

  it('may name a condition only for test codes when assignment is random', async () => {
    const study = await openStudy({ conditions: ['Hints'] });
    const hints = (await conditionsOf(study.id))[1];
    const real = await app.request('POST', `/api/studies/${study.id}/participants`, {
      cookie,
      body: { count: 1, isTest: false, conditionId: hints?.id },
    });
    expect([real.status, code(real.body)]).toEqual([400, 'condition_not_allowed']);
    const [test] = await makeCodes(study.id, { count: 1, isTest: true, conditionId: hints?.id });
    expect(test?.conditionId).toBe(hints?.id);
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

  it('refuses biometric events in course mode, even valid ones', async () => {
    const study = await openStudy();
    const { token, participantId } = await joinStudy(study.joinCode);
    const started = (await start(token)).body;
    expect(started.signals).toEqual({ mouse: false, face: false, faceBlendshapes: false });
    const session = started.session;
    const ids = { studyId: study.id, sessionId: session.id, participantId };
    const res = await send(token, [
      sampleEvent('signal.face', ids),
      sampleEvent('signal.mouse', ids),
    ]);
    expect(res.results.map((r) => r.reason)).toEqual([
      'biometric_not_allowed',
      'biometric_not_allowed',
    ]);
    expect(await app.database.collections.events.countDocuments({ sessionId: session.id })).toBe(0);
  });

  it('takes biometric events in lab mode only for the signals the participant agreed to', async () => {
    const signals = { mouse: true, face: true, faceBlendshapes: true };
    const study = await openStudy({ mode: 'lab', signals });
    const { token, participantId } = await joinStudy(study.joinCode, { face: true, mouse: false });
    const started = (await start(token)).body;
    // The browser starts only what the participant agreed to.
    expect(started.signals).toEqual({ mouse: false, face: true, faceBlendshapes: true });
    const session = started.session;
    const ids = { studyId: study.id, sessionId: session.id, participantId };
    const face = sampleEvent('signal.face', ids);
    const res = await send(token, [face, sampleEvent('signal.mouse', ids)]);
    expect(res.results.map((r) => r.status)).toEqual(['accepted', 'rejected']);
    expect(res.results[1]?.reason).toBe('no_consent');
    const stored = await app.database.collections.events.find({ sessionId: session.id }).toArray();
    expect(stored.map((e) => e._id)).toEqual([face.eventId]);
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
