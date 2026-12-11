import { createHash } from 'node:crypto';

import {
  ApiError,
  DEFAULT_CHECKIN_CONFIG,
  DEFAULT_CONSENT_TEXT,
  JoinCode,
  StudyListResponse,
  StudyResponse,
  TaskListResponse,
} from '@tunnelma/shared';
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

const newStudy = {
  title: 'Intro Python, autumn',
  mode: 'course',
  consentText: DEFAULT_CONSENT_TEXT,
  taskIds: ['py-variables', 'py-loops'],
};

async function create(body: object = newStudy) {
  const res = await app.request('POST', '/api/studies', { cookie, body });
  expect(res.status).toBe(201);
  return StudyResponse.parse(res.body).study;
}

const code = (body: unknown) => ApiError.parse(body).error.code;

describe('studies', () => {
  it('creates a draft with a join code, consent version 1, default check-ins and a condition', async () => {
    const study = await create();
    expect(study).toMatchObject({ status: 'draft', mode: 'course', taskIds: newStudy.taskIds });
    expect(JoinCode.safeParse(study.joinCode).success).toBe(true);
    expect(study.consentVersions).toHaveLength(1);
    expect(study.consentVersions[0]?.sha256).toBe(
      createHash('sha256').update(DEFAULT_CONSENT_TEXT).digest('hex'),
    );
    expect(study.checkins).toEqual(DEFAULT_CHECKIN_CONFIG);
    const conditions = await app.database.collections.conditions
      .find({ studyId: study.id })
      .toArray();
    expect(conditions).toMatchObject([
      { name: 'Default', support: { type: 'none' }, groupSize: 1 },
    ]);
  });

  it('rejects unknown and repeated tasks', async () => {
    const unknown = await app.request('POST', '/api/studies', {
      cookie,
      body: { ...newStudy, taskIds: ['py-nope'] },
    });
    expect([unknown.status, code(unknown.body)]).toEqual([400, 'unknown_task']);
    const repeated = await app.request('POST', '/api/studies', {
      cookie,
      body: { ...newStudy, taskIds: ['py-loops', 'py-loops'] },
    });
    expect(code(repeated.body)).toBe('duplicate_task');
  });

  it('keeps every consent version and adds one only when the text changes', async () => {
    const study = await create();
    const patch = (body: object) =>
      app.request('PATCH', `/api/studies/${study.id}`, { cookie, body });
    await patch({ consentText: DEFAULT_CONSENT_TEXT, title: 'Renamed' });
    const changed = StudyResponse.parse((await patch({ consentText: 'New text.' })).body).study;
    expect(changed.title).toBe('Renamed');
    expect(changed.consentVersions.map((v) => v.version)).toEqual([1, 2]);
    expect(changed.consentVersions[0]?.text).toBe(DEFAULT_CONSENT_TEXT);
    expect(changed.consentVersions[1]?.text).toBe('New text.');
  });

  it('locks the mode once the study leaves draft', async () => {
    const study = await create();
    const path = `/api/studies/${study.id}`;
    expect((await app.request('PATCH', path, { cookie, body: { mode: 'lab' } })).status).toBe(200);
    await app.request('PATCH', path, { cookie, body: { status: 'active' } });
    const locked = await app.request('PATCH', path, { cookie, body: { mode: 'course' } });
    expect([locked.status, code(locked.body)]).toEqual([409, 'mode_locked']);
  });

  it('makes a new join code on request', async () => {
    const study = await create();
    const res = await app.request('POST', `/api/studies/${study.id}/join-code`, { cookie });
    expect(StudyResponse.parse(res.body).study.joinCode).not.toBe(study.joinCode);
  });

  it('lists studies with their counts', async () => {
    const study = await create();
    const list = StudyListResponse.parse(
      (await app.request('GET', '/api/studies', { cookie })).body,
    );
    expect(list.studies.find((s) => s.id === study.id)).toMatchObject({
      participants: 0,
      sessions: 0,
    });
  });

  it('answers 404 for unknown studies', async () => {
    const res = await app.request('GET', '/api/studies/01938f7e-8c1a-7b3e-9f2a-1c2d3e4f5a6b', {
      cookie,
    });
    expect(res.status).toBe(404);
  });

  it('lets viewers read but not change', async () => {
    const viewer = await app.login('viewer');
    expect((await app.request('GET', '/api/studies', { cookie: viewer.cookie })).status).toBe(200);
    const res = await app.request('POST', '/api/studies', {
      cookie: viewer.cookie,
      body: newStudy,
    });
    expect([res.status, code(res.body)]).toEqual([403, 'forbidden']);
  });
});

describe('GET /api/tasks', () => {
  it('lists the task library without prompts, tests or solutions', async () => {
    const res = await app.request('GET', '/api/tasks', { cookie });
    const { tasks } = TaskListResponse.parse(res.body);
    expect(tasks).toHaveLength(7);
    const text = JSON.stringify(res.body);
    expect(text).not.toContain('def test_');
    expect(text).not.toContain('solution');
  });
});
