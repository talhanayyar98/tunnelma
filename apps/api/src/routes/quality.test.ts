import type { ClientEvent } from '@tunnelma/shared';
import {
  DEFAULT_CONSENT_TEXT,
  JoinResponse,
  LiveResponse,
  newId,
  QualityResponse,
  StartSessionResponse,
  StudyResponse,
} from '@tunnelma/shared';
import { sampleEvent } from '@tunnelma/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { TestApp } from '../test/app';
import { startTestApp } from '../test/app';

let app: TestApp;
let cookie: string;
beforeAll(async () => {
  app = await startTestApp();
  ({ cookie } = await app.login('viewer'));
});
afterAll(() => app.close());

/** A participant who joined a new open study and started its session. */
async function inSession(options: {
  mode: 'course' | 'lab';
  choices?: { face?: boolean; mouse?: boolean };
}) {
  const { cookie: researcher } = await app.login('researcher');
  const taskSetId = await app.taskSet(researcher, ['py-variables']);
  const study = StudyResponse.parse(
    (
      await app.request('POST', '/api/studies', {
        cookie: researcher,
        body: {
          title: 'Quality',
          mode: options.mode,
          consentText: DEFAULT_CONSENT_TEXT,
          schedule: [{ title: 'Session 1', taskSetId, opensAt: null, minGapHours: null }],
          ...(options.mode === 'lab' && {
            signals: { face: true, mouse: true, faceBlendshapes: false },
          }),
        },
      })
    ).body,
  ).study;
  await app.request('PATCH', `/api/studies/${study.id}`, {
    cookie: researcher,
    body: { status: 'active' },
  });
  const joined = JoinResponse.parse(
    (
      await app.request('POST', '/api/participants', {
        body: { joinCode: study.joinCode, consentVersion: 1, choices: options.choices ?? {} },
      })
    ).body,
  );
  const start = StartSessionResponse.parse(
    (
      await app.request('POST', '/api/sessions', {
        token: joined.token,
        body: {
          client: {
            browser: 'Firefox 145',
            os: 'Linux',
            viewportWidth: 1280,
            viewportHeight: 800,
            timezoneOffsetMin: -120,
            language: 'en-GB',
          },
        },
      })
    ).body,
  );
  const ids = {
    studyId: study.id,
    sessionId: start.session.id,
    participantId: joined.participantId,
  };
  return { study, joined, start, ids };
}

describe('data quality', () => {
  it('measures each session and lists the sessions running now', async () => {
    const { study, joined, start, ids } = await inSession({ mode: 'course' });
    const pageLoadId = newId();
    // Sent as they happen: device time now, so nothing counts as a late upload.
    const numbered = (event: ClientEvent, seq: number): ClientEvent => ({
      ...event,
      clientTs: new Date().toISOString(),
      clockOffsetMs: 0,
      pageLoadId,
      seq,
    });
    const sent = await app.request('POST', '/api/events', {
      token: joined.token,
      body: {
        events: [
          numbered(sampleEvent('clock.sync', ids, 0), 1),
          numbered(sampleEvent('task.open', ids, 1_000), 2),
          // seq 3 never arrives
          numbered(sampleEvent('code.run', ids, 5_000), 4),
          { ...sampleEvent('code.run', ids, 6_000), type: 'code.nonsense' },
        ],
      },
    });
    expect(sent.body).toMatchObject({ accepted: 3, rejected: 1 });

    const live = LiveResponse.parse(
      (await app.request('GET', `/api/studies/${study.id}/live`, { cookie })).body,
    ).live;
    expect(live).toMatchObject([
      { sessionId: start.session.id, participantCode: joined.code, index: 1, eventsLastMinute: 3 },
    ]);

    await app.request('POST', `/api/sessions/${start.session.id}/end`, {
      token: joined.token,
      body: { reason: 'finished' },
    });
    const res = await app.request('GET', `/api/studies/${study.id}/quality`, { cookie });
    expect(res.status).toBe(200);
    const quality = QualityResponse.parse(res.body);
    expect(quality.live).toEqual([]);
    expect(quality.sessions).toHaveLength(1);
    expect(quality.sessions[0]).toMatchObject({
      sessionId: start.session.id,
      participantCode: joined.code,
      status: 'ended',
      received: 3,
      expected: 4,
      coverage: 0.75,
      rejected: 1,
      pageLoads: 1,
      clockOffsetMs: 40,
      flags: ['events_lost', 'events_rejected'],
      signals: { face: null, mouse: null },
    });
  });

  it('measures the lab signals a session records', async () => {
    const { study, joined, start, ids } = await inSession({
      mode: 'lab',
      choices: { face: true, mouse: false },
    });
    const sent = await app.request('POST', '/api/events', {
      token: joined.token,
      body: {
        events: [
          sampleEvent('task.open', ids, 1_000),
          sampleEvent('signal.face', ids, 6_000),
          sampleEvent('signal.face', ids, 11_000),
        ],
      },
    });
    expect(sent.body).toMatchObject({ accepted: 3 });
    await app.request('POST', `/api/sessions/${start.session.id}/end`, {
      token: joined.token,
      body: { reason: 'finished' },
    });
    const quality = QualityResponse.parse(
      (await app.request('GET', `/api/studies/${study.id}/quality`, { cookie })).body,
    );
    // Two 5-s windows over the 10 s since the task opened; the mouse was declined.
    expect(quality.sessions[0]?.signals).toEqual({
      face: { windows: 2, coverage: 1, faceShare: 0.98 },
      mouse: null,
    });
    expect(quality.sessions[0]?.flags).not.toContain('signals_missing');
  });
});
