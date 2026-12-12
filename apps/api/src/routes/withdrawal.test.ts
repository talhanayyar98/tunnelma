import {
  ApiError,
  AuditResponse,
  DEFAULT_CONSENT_TEXT,
  JoinResponse,
  ParticipantListResponse,
  SessionListResponse,
  StartSessionResponse,
  StudyResponse,
  WithdrawResponse,
} from '@tunnelma/shared';
import { sampleEvent } from '@tunnelma/shared/testing';
import { strFromU8, unzipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { sweepData } from '../services/withdrawal';
import type { TestApp } from '../test/app';
import { startTestApp } from '../test/app';

let app: TestApp;
let cookie: string;
let setId: string;
beforeAll(async () => {
  app = await startTestApp();
  ({ cookie } = await app.login('researcher'));
  setId = await app.taskSet(cookie, ['py-variables']);
});
afterAll(() => app.close());

const client = {
  browser: 'Firefox 145',
  os: 'Linux',
  viewportWidth: 1280,
  viewportHeight: 800,
  timezoneOffsetMin: -120,
  language: 'en-GB',
};

async function openStudy(title: string) {
  const created = await app.request('POST', '/api/studies', {
    cookie,
    body: {
      title,
      mode: 'course',
      consentText: DEFAULT_CONSENT_TEXT,
      schedule: [{ title: 'Session 1', taskSetId: setId, opensAt: null, minGapHours: null }],
    },
  });
  const study = StudyResponse.parse(created.body).study;
  await app.request('PATCH', `/api/studies/${study.id}`, { cookie, body: { status: 'active' } });
  return study;
}

/** A participant with a started session and two events. */
async function participantIn(joinCode: string) {
  const joined = JoinResponse.parse(
    (
      await app.request('POST', '/api/participants', {
        body: { joinCode, consentVersion: 1, choices: {} },
      })
    ).body,
  );
  const start = StartSessionResponse.parse(
    (await app.request('POST', '/api/sessions', { token: joined.token, body: { client } })).body,
  );
  const ids = {
    studyId: start.study.id,
    sessionId: start.session.id,
    participantId: joined.participantId,
  };
  const sent = await app.request('POST', '/api/events', {
    token: joined.token,
    body: { events: [sampleEvent('task.open', ids, 100), sampleEvent('code.run', ids, 2_000)] },
  });
  expect(sent.body).toMatchObject({ accepted: 2 });
  return { ...joined, sessionId: start.session.id };
}

async function exportOf(studyId: string): Promise<(name: string) => string> {
  const res = await fetch(`${app.base}/api/studies/${studyId}/export`, { headers: { cookie } });
  const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
  return (name) => {
    const file = files[name];
    if (!file) throw new Error(`Missing ${name}`);
    return strFromU8(file);
  };
}

async function auditOf(studyId: string) {
  const res = await app.request('GET', `/api/audit?studyId=${studyId}`, { cookie });
  return AuditResponse.parse(res.body).entries;
}

describe('a participant who withdraws', () => {
  it('is refused from then on, left out at once, and deleted by the sweep', async () => {
    const study = await openStudy('Withdrawal');
    const stays = await participantIn(study.joinCode);
    const leaves = await participantIn(study.joinCode);

    const res = await app.request('POST', '/api/participants/me/withdraw', {
      token: leaves.token,
    });
    expect(res.status).toBe(200);
    WithdrawResponse.parse(res.body);

    // Events still in the browser's queue can't bring data back.
    const late = await app.request('POST', '/api/events', {
      token: leaves.token,
      body: { events: [sampleEvent('code.run')] },
    });
    expect(late.status).toBe(410);
    expect(ApiError.parse(late.body).error.code).toBe('withdrawn');
    const me = await app.request('GET', '/api/participants/me', { token: leaves.token });
    expect(me.status).toBe(410);
    const login = await app.request('POST', '/api/participants/login', {
      body: { personalCode: leaves.personalCode },
    });
    expect(login.status).toBe(410);

    // Left out of views and exports before the sweep.
    const sessions = await app.request('GET', `/api/studies/${study.id}/sessions`, { cookie });
    expect(SessionListResponse.parse(sessions.body).sessions.map((s) => s.id)).toEqual([
      stays.sessionId,
    ]);
    const view = await app.request('GET', `/api/sessions/${leaves.sessionId}/events`, { cookie });
    expect(view.status).toBe(410);
    const file = await exportOf(study.id);
    expect(file('participants.csv')).toContain(leaves.code);
    expect(file('sessions.csv')).not.toContain(leaves.sessionId);
    expect(file('events.jsonl')).not.toContain(leaves.participantId);
    expect(file('events.jsonl')).toContain(stays.participantId);

    await sweepData(app.database.collections, new Date());
    const c = app.database.collections;
    expect(await c.events.countDocuments({ participantId: leaves.participantId })).toBe(0);
    expect(await c.sessions.countDocuments({ participantId: leaves.participantId })).toBe(0);
    expect(await c.events.countDocuments({ participantId: stays.participantId })).toBe(2);
    // The tombstone: the participant row and the consent record stay, marked.
    const row = await c.participants.findOne({ _id: leaves.participantId });
    expect(row?.withdrawnAt).toBeInstanceOf(Date);
    expect(row?.dataDeletedAt).toBeInstanceOf(Date);
    const consent = await c.consents.findOne({ participantId: leaves.participantId });
    expect(consent?.withdrawnAt).toBeInstanceOf(Date);

    const entries = await auditOf(study.id);
    const withdrawal = entries.find((e) => e.action === 'participant.withdraw');
    expect(withdrawal).toMatchObject({ actor: null, details: 'by the participant' });
    expect(entries.find((e) => e.action === 'participant.data_deleted')).toMatchObject({
      actor: null,
      target: { label: leaves.code },
      details: 'withdrawn; 2 events and 1 sessions deleted',
    });
    // A second sweep finds nothing more to do.
    expect(await sweepData(c, new Date())).toEqual({ participants: 0, studies: 0 });
  });

  it('can be withdrawn by a researcher who types their code', async () => {
    const study = await openStudy('Withdrawn by a researcher');
    const p = await participantIn(study.joinCode);
    const path = `/api/participants/${p.participantId}/withdraw`;

    const { cookie: viewer } = await app.login('viewer');
    expect(
      (await app.request('POST', path, { cookie: viewer, body: { code: p.code } })).status,
    ).toBe(403);
    const wrong = await app.request('POST', path, { cookie, body: { code: 'P999' } });
    expect(wrong.status).toBe(400);
    expect(ApiError.parse(wrong.body).error.code).toBe('code_mismatch');

    expect((await app.request('POST', path, { cookie, body: { code: p.code } })).status).toBe(200);
    const again = await app.request('POST', path, { cookie, body: { code: p.code } });
    expect(ApiError.parse(again.body).error.code).toBe('already_withdrawn');

    const session = await app.database.collections.sessions.findOne({ _id: p.sessionId });
    expect(session).toMatchObject({ status: 'ended', endReason: 'withdrawn' });
    const list = await app.request('GET', `/api/studies/${study.id}/participants`, { cookie });
    expect(ParticipantListResponse.parse(list.body).participants[0]?.withdrawnAt).not.toBeNull();
    const entry = (await auditOf(study.id)).find((e) => e.action === 'participant.withdraw');
    expect(entry?.actor).not.toBeNull();
    expect(entry?.details).toBe('on the participant’s behalf');
  });
});

describe('retention', () => {
  it('deletes a closed study’s participant data once its period ends, and it stays closed', async () => {
    const study = await openStudy('Retention');
    const p = await participantIn(study.joinCode);
    await app.request('PATCH', `/api/studies/${study.id}`, {
      cookie,
      body: { status: 'closed', retentionDays: 30 },
    });
    const c = app.database.collections;
    const day = 24 * 3_600_000;

    expect((await sweepData(c, new Date(Date.now() + 29 * day))).studies).toBe(0);
    expect(await c.events.countDocuments({ studyId: study.id })).toBe(2);

    expect((await sweepData(c, new Date(Date.now() + 31 * day))).studies).toBe(1);
    for (const collection of [c.events, c.sessions, c.participants, c.consents]) {
      expect(await collection.countDocuments({ studyId: study.id })).toBe(0);
    }
    expect(await c.conditions.countDocuments({ studyId: study.id })).toBe(1);
    expect((await c.studies.findOne({ _id: study.id }))?.dataDeletedAt).toBeInstanceOf(Date);
    expect(await c.participants.countDocuments({ _id: p.participantId })).toBe(0);

    const reopen = await app.request('PATCH', `/api/studies/${study.id}`, {
      cookie,
      body: { status: 'active' },
    });
    expect(ApiError.parse(reopen.body).error.code).toBe('data_deleted');
    expect((await auditOf(study.id)).map((e) => e.action)).toContain('study.data_deleted');
  });
});

describe('the activity log', () => {
  it('records viewing and exporting, pages from newest to oldest, and is whole only for admins', async () => {
    const study = await openStudy('Activity');
    const p = await participantIn(study.joinCode);
    await app.request('GET', `/api/sessions/${p.sessionId}/events`, { cookie });
    await exportOf(study.id);

    const entries = await auditOf(study.id);
    expect(entries.slice(0, 2).map((e) => e.action)).toEqual(['study.export', 'session.view']);
    expect(entries[1]?.target.label).toBe(`${p.code}, session 1`);

    const first = await app.request('GET', `/api/audit?studyId=${study.id}&limit=2`, { cookie });
    const page = AuditResponse.parse(first.body);
    expect(page.entries.map((e) => e.id)).toEqual(entries.slice(0, 2).map((e) => e.id));
    const second = await app.request(
      'GET',
      `/api/audit?studyId=${study.id}&limit=2&before=${page.next ?? ''}`,
      { cookie },
    );
    expect(AuditResponse.parse(second.body).entries.map((e) => e.id)).toEqual(
      entries.slice(2, 4).map((e) => e.id),
    );

    expect((await app.request('GET', '/api/audit', { cookie })).status).toBe(403);
    const { cookie: admin } = await app.login('admin');
    const all = await app.request('GET', '/api/audit', { cookie: admin });
    expect(all.status).toBe(200);
    expect(AuditResponse.parse(all.body).entries.length).toBeGreaterThan(entries.length);
  });
});
