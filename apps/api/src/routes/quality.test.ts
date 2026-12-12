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

describe('data quality', () => {
  it('measures each session and lists the sessions running now', async () => {
    const { cookie: researcher } = await app.login('researcher');
    const taskSetId = await app.taskSet(researcher, ['py-variables']);
    const study = StudyResponse.parse(
      (
        await app.request('POST', '/api/studies', {
          cookie: researcher,
          body: {
            title: 'Quality',
            mode: 'course',
            consentText: DEFAULT_CONSENT_TEXT,
            schedule: [{ title: 'Session 1', taskSetId, opensAt: null, minGapHours: null }],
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
          body: { joinCode: study.joinCode, consentVersion: 1, choices: {} },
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
    });
  });
});
