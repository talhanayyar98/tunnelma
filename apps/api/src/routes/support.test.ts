import type { ClientEvent, PayloadOf, SupportType } from '@tunnelma/shared';
import {
  ApiError,
  ConditionListResponse,
  DEFAULT_CONSENT_TEXT,
  DEFAULT_SUPPORT,
  JoinResponse,
  newId,
  StartSessionResponse,
  StudyResponse,
  SupportPollResponse,
} from '@tunnelma/shared';
import type { SampleIds } from '@tunnelma/shared/testing';
import { SAMPLE_PAYLOADS, sampleEvent } from '@tunnelma/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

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

const S = 1000;
const client = {
  browser: 'Firefox 145',
  os: 'Linux',
  viewportWidth: 1280,
  viewportHeight: 800,
  timezoneOffsetMin: -120,
  language: 'en-GB',
};

/** An open study whose one condition gives this support, and a participant in a session. */
async function inSession(type: SupportType) {
  const created = await app.request('POST', '/api/studies', {
    cookie,
    body: {
      title: `Support: ${type}`,
      mode: 'course',
      consentText: DEFAULT_CONSENT_TEXT,
      schedule: [{ title: 'Session 1', taskSetId: setId, opensAt: null, minGapHours: null }],
    },
  });
  const study = StudyResponse.parse(created.body).study;
  const [condition] = ConditionListResponse.parse(
    (await app.request('GET', `/api/studies/${study.id}/conditions`, { cookie })).body,
  ).conditions;
  await app.request('PATCH', `/api/conditions/${condition?.id ?? ''}`, {
    cookie,
    body: { support: { ...DEFAULT_SUPPORT, type } },
  });
  await app.request('PATCH', `/api/studies/${study.id}`, { cookie, body: { status: 'active' } });
  const joined = JoinResponse.parse(
    (
      await app.request('POST', '/api/participants', {
        body: { joinCode: study.joinCode, consentVersion: 1, choices: {} },
      })
    ).body,
  );
  const start = StartSessionResponse.parse(
    (await app.request('POST', '/api/sessions', { token: joined.token, body: { client } })).body,
  );
  const ids: SampleIds = {
    studyId: study.id,
    sessionId: start.session.id,
    participantId: joined.participantId,
  };
  const send = (events: ClientEvent[]) =>
    app.request('POST', '/api/events', { token: joined.token, body: { events } });
  const poll = async (sessionMs: number) => {
    const res = await app.request('POST', `/api/sessions/${start.session.id}/support`, {
      token: joined.token,
      body: { sessionMs },
    });
    expect(res.status).toBe(200);
    return SupportPollResponse.parse(res.body).hints;
  };
  const triggers = () =>
    app.database.collections.events
      .find<{ clientMono: number; source: string; payload: PayloadOf<'support.trigger'> }>({
        sessionId: start.session.id,
        type: 'support.trigger',
      })
      .toArray();
  return { ids, send, poll, triggers, token: joined.token, sessionId: start.session.id };
}

/** The task opened at 0, then three failed runs at 70, 80 and 90 s. */
function failing(ids: SampleIds): ClientEvent[] {
  return [
    sampleEvent('task.open', ids, 0),
    ...[70, 80, 90].flatMap((t) => {
      const runId = newId();
      return [
        {
          ...sampleEvent('code.run', ids, t * S),
          payload: { ...SAMPLE_PAYLOADS['code.run'], runId },
        },
        {
          ...sampleEvent('test.result', ids, t * S),
          payload: { ...SAMPLE_PAYLOADS['test.result'], runId },
        },
      ];
    }),
  ];
}

describe('POST /sessions/:id/support', () => {
  it('gives the task’s first hint after three failed runs, until it is shown', async () => {
    const p = await inSession('scripted');
    expect(await p.poll(60 * S)).toEqual([]);
    await p.send(failing(p.ids));
    const [hint, ...more] = await p.poll(95 * S);
    expect(more).toEqual([]);
    expect(hint).toMatchObject({
      taskId: 'py-variables',
      kind: 'task',
      hintIndex: 1,
      why: '3 failed runs in 2 min',
    });
    expect(hint?.text).toContain('multiply');

    // Asked again before the page reported it: the same hint, and the trigger is stored once.
    expect((await p.poll(96 * S)).map((h) => h.hintId)).toEqual([hint?.hintId]);
    const stored = await p.triggers();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      source: 'server',
      clientMono: 90 * S,
      payload: { rule: 'failed_runs', outcome: 'delivered', hintId: hint?.hintId },
    });

    await p.send([
      {
        ...sampleEvent('hint.shown', p.ids, 97 * S),
        payload: { ...SAMPLE_PAYLOADS['hint.shown'], hintId: hint?.hintId ?? '' },
      },
    ]);
    expect(await p.poll(98 * S)).toEqual([]);
  });

  it('logs the same trigger without support, and gives nothing', async () => {
    const p = await inSession('none');
    await p.send(failing(p.ids));
    expect(await p.poll(95 * S)).toEqual([]);
    const stored = await p.triggers();
    expect(stored.map((e) => [e.clientMono, e.payload.outcome])).toEqual([[90 * S, 'logged_only']]);
  });

  it('answers only for the participant’s own active session', async () => {
    const p = await inSession('scripted');
    const other = await inSession('scripted');
    const res = await app.request('POST', `/api/sessions/${other.sessionId}/support`, {
      token: p.token,
      body: { sessionMs: 1_000 },
    });
    expect(res.status).toBe(404);
    await app.request('POST', `/api/sessions/${p.sessionId}/end`, {
      token: p.token,
      body: { reason: 'left' },
    });
    const ended = await app.request('POST', `/api/sessions/${p.sessionId}/support`, {
      token: p.token,
      body: { sessionMs: 2_000 },
    });
    expect([ended.status, ApiError.parse(ended.body).error.code]).toEqual([409, 'session_ended']);
  });
});
