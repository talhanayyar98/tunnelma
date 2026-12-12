import type { JoinResponse, SessionEventsResponse } from '@tunnelma/shared';
import {
  columnsOf,
  DEFAULT_CONSENT_TEXT,
  EVENT_TYPES,
  eventColumns,
  eventFileName,
  EXPORT_TABLES,
  renderDataDictionary,
  SCHEMA_VERSION,
  SessionListResponse,
  StartSessionResponse,
  StudyResponse,
} from '@tunnelma/shared';
import type { SampleIds } from '@tunnelma/shared/testing';
import { SAMPLE_PAYLOADS, sampleEvent } from '@tunnelma/shared/testing';
import { strFromU8, unzipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { TestApp } from '../test/app';
import { startTestApp } from '../test/app';

let app: TestApp;
let cookie: string;
let studyId: string;
let sessionId: string;
let sent: object[];

beforeAll(async () => {
  app = await startTestApp();
  ({ cookie } = await app.login('researcher'));
  const taskSetId = await app.taskSet(cookie, ['py-loops']);
  const created = await app.request('POST', '/api/studies', {
    cookie,
    body: {
      title: 'Intro Python, autumn 2026',
      mode: 'course',
      consentText: DEFAULT_CONSENT_TEXT,
      schedule: [{ title: 'Session 1', taskSetId, opensAt: null, minGapHours: null }],
    },
  });
  const study = StudyResponse.parse(created.body).study;
  studyId = study.id;
  await app.request('PATCH', `/api/studies/${studyId}`, { cookie, body: { status: 'active' } });
  const joined = (
    await app.request('POST', '/api/participants', {
      body: { joinCode: study.joinCode, consentVersion: 1, choices: {} },
    })
  ).body as JoinResponse;
  const started = await app.request('POST', '/api/sessions', {
    token: joined.token,
    body: {
      client: {
        browser: 'Firefox 140',
        os: 'Linux',
        viewportWidth: 1280,
        viewportHeight: 800,
        timezoneOffsetMin: -120,
        language: 'en-GB',
      },
    },
  });
  sessionId = StartSessionResponse.parse(started.body).session.id;
  const ids: SampleIds = { studyId, sessionId, participantId: joined.participantId };
  // Sent out of order on purpose: the server sorts by clientMono.
  sent = [
    sampleEvent('test.result', ids, 3_000),
    sampleEvent('task.open', ids, 100),
    {
      ...sampleEvent('code.edit', ids, 1_000),
      payload: {
        ...SAMPLE_PAYLOADS['code.edit'],
        changes: [{ offset: 0, deleted: 0, inserted: 'print("a, b")\n' }],
      },
    },
    sampleEvent('code.run', ids, 2_000),
    {
      ...sampleEvent('test.result', ids, 4_000),
      payload: { ...SAMPLE_PAYLOADS['test.result'], passed: 2, total: 2 },
    },
    sampleEvent('checkin.shown', ids, 5_000),
    sampleEvent('checkin.response', ids, 6_000),
  ];
  const res = await app.request('POST', '/api/events', {
    token: joined.token,
    body: { events: sent },
  });
  expect(res.body).toMatchObject({ accepted: sent.length });
});
afterAll(() => app.close());

describe('session views', () => {
  it('lists sessions with participant code and counts', async () => {
    const res = await app.request('GET', `/api/studies/${studyId}/sessions`, { cookie });
    const [item] = SessionListResponse.parse(res.body).sessions;
    expect(item).toMatchObject({
      id: sessionId,
      participantCode: 'P001',
      events: sent.length,
      tasksSolved: 1,
      checkinsAnswered: 1,
    });
    expect(item?.lastEventAt).not.toBeNull();
  });

  it('returns one session’s events in clientMono order', async () => {
    const res = await app.request('GET', `/api/sessions/${sessionId}/events`, { cookie });
    const body = res.body as SessionEventsResponse;
    const monos = body.events.map((e) => e.clientMono);
    expect(monos).toEqual([...monos].sort((a, b) => a - b));
    expect(body.events[0]).toMatchObject({ type: 'task.open', synthetic: false });
    expect(typeof body.events[0]?.serverTs).toBe('string');
  });

  it('finds a session by participant code and session number, as in links', async () => {
    const byRef = async (ref: string) =>
      app.request('GET', `/api/studies/${studyId}/sessions/${ref}/events`, { cookie });
    for (const ref of ['P001-1', 'p001-1']) {
      const res = await byRef(ref);
      expect((res.body as SessionEventsResponse).session.id).toBe(sessionId);
    }
    for (const ref of ['P001-2', 'P001-1-a2', 'P002-1', 'nonsense']) {
      expect((await byRef(ref)).status).toBe(404);
    }
  });
});

describe('GET /api/studies/:id/export', () => {
  async function download(withCookie: string) {
    return fetch(`${app.base}/api/studies/${studyId}/export`, { headers: { cookie: withCookie } });
  }

  it('is a zip whose files and columns match the data dictionary', async () => {
    const res = await download(cookie);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/zip');
    expect(res.headers.get('content-disposition')).toMatch(
      /filename="tunnelma-intro-python-autumn-2026-\d{4}-\d{2}-\d{2}\.zip"/,
    );
    const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const text = (name: string) => {
      const file = files[name];
      if (!file) throw new Error(`Missing ${name}`);
      return strFromU8(file);
    };

    const taskFiles = Object.keys(files).filter((name) => name.startsWith('tasks/'));
    expect(taskFiles.length).toBeGreaterThan(0);
    expect(Object.keys(files).sort()).toEqual(
      [
        ...taskFiles,
        'README.txt',
        'DATA_DICTIONARY.md',
        'study.json',
        'events.jsonl',
        ...EXPORT_TABLES.map((t) => t.file),
        ...EVENT_TYPES.map(eventFileName),
      ].sort(),
    );
    expect(text('DATA_DICTIONARY.md')).toBe(renderDataDictionary());

    for (const table of EXPORT_TABLES) {
      const header = text(table.file).split('\n')[0];
      expect(header).toBe(
        columnsOf(table.schema)
          .map((c) => c.name)
          .join(','),
      );
    }
    for (const type of EVENT_TYPES) {
      const header = text(eventFileName(type)).split('\n')[0];
      expect(header).toBe(
        eventColumns(type)
          .map((c) => c.name)
          .join(','),
      );
    }

    expect(text('events.jsonl').trim().split('\n')).toHaveLength(sent.length);
    expect(text('events_test_result.csv').trim().split('\n')).toHaveLength(3);
    expect(text('events_code_edit.csv')).toContain(
      '"[{""offset"":0,""deleted"":0,""inserted"":""print(\\""a, b\\"")\\n""}]"',
    );
    expect(text('participants.csv')).toContain(',P001,');
    const [header = '', summary = ''] = text('session_summary.csv').trim().split('\n');
    const cells = summary.split(',');
    const cell = (name: string) => cells[header.split(',').indexOf(name)];
    expect(cell('sessionId')).toBe(sessionId);
    // One run, which ended in an error; a later test result passed every test.
    expect([cell('runs'), cell('failedRuns'), cell('tasksSolved')]).toEqual(['1', '1', '1']);
    expect([cell('checkinsShown'), cell('checkinsAnswered')]).toEqual(['1', '1']);
    expect(text('task_versions.csv')).toContain('py-loops');
    const loops = taskFiles.find((name) => name.startsWith('tasks/py-loops@'));
    expect(text(loops ?? '')).toContain('format: tunnelma-task/1');
    expect(text(loops ?? '')).toContain("solution: ''");
    expect(text('README.txt')).toContain(`Event schema version: ${SCHEMA_VERSION}`);
  });

  it('is not available to viewers', async () => {
    const viewer = await app.login('viewer');
    expect((await download(viewer.cookie)).status).toBe(403);
  });
});
