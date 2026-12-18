import type { ClientEvent, MlModelInfo, PayloadOf, SupportConfig } from '@tunnelma/shared';
import {
  ConditionListResponse,
  COURSE_FEATURES,
  DEFAULT_CONSENT_TEXT,
  DEFAULT_SUPPORT,
  JoinResponse,
  LAB_FEATURES,
  MlModelsResponse,
  newId,
  StartSessionResponse,
  StudyResponse,
  SupportPollResponse,
} from '@tunnelma/shared';
import type { SampleIds } from '@tunnelma/shared/testing';
import { SAMPLE_PAYLOADS, sampleEvent } from '@tunnelma/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { Estimate, EstimateRequest, MlService } from '../services/ml/client';
import { MlError } from '../services/ml/client';
import { formGroup } from '../services/groups';
import type { TestApp } from '../test/app';
import { startTestApp } from '../test/app';

const S = 1000;

const MODEL: MlModelInfo = {
  id: 'course-v1',
  mode: 'course',
  version: '3808ddf258c5',
  synthetic: true,
  data: 'Synthetic sessions.',
  trainedAt: '2026-12-18T15:29:31Z',
  features: [...COURSE_FEATURES],
  card: '# Model card: course-v1\n',
};

/** An ML service that answers with a set probability, or is down. */
class FakeMl implements MlService {
  probability = 0.9;
  down = false;
  requests: EstimateRequest[] = [];

  models = (): Promise<MlModelInfo[]> =>
    this.down
      ? Promise.reject(new MlError('unavailable', 'The ML service could not be reached.'))
      : Promise.resolve([MODEL]);

  estimate = (request: EstimateRequest): Promise<Estimate> => {
    this.requests.push(request);
    if (this.down) {
      return Promise.reject(new MlError('unavailable', 'The ML service could not be reached.'));
    }
    return Promise.resolve({
      model: { id: request.model, version: MODEL.version, synthetic: true },
      state: this.probability >= 0.5 ? 'struggling' : 'not_struggling',
      probability: this.probability,
    });
  };
}

const ml = new FakeMl();
let app: TestApp;
let cookie: string;
let setId: string;
beforeAll(async () => {
  app = await startTestApp({ ml });
  ({ cookie } = await app.login('researcher'));
  setId = await app.taskSet(cookie, ['py-variables', 'py-strings']);
});
afterAll(() => app.close());
beforeEach(() => {
  ml.probability = 0.9;
  ml.down = false;
  ml.requests = [];
});

const client = {
  browser: 'Firefox 145',
  os: 'Linux',
  viewportWidth: 1280,
  viewportHeight: 800,
  timezoneOffsetMin: -120,
  language: 'en-GB',
};

/**
 * An open study, with or without estimation, whose condition has this support. A lab study has
 * webcam and mouse features and estimates with lab-v1.
 */
async function openStudy(options: {
  estimation: boolean;
  support?: Partial<SupportConfig>;
  groupSize?: number;
  lab?: boolean;
}) {
  const created = await app.request('POST', '/api/studies', {
    cookie,
    body: {
      title: 'Estimates',
      mode: options.lab ? 'lab' : 'course',
      consentText: DEFAULT_CONSENT_TEXT,
      schedule: [{ title: 'Session 1', taskSetId: setId, opensAt: null, minGapHours: null }],
      ...(options.lab && { signals: { face: true, mouse: true, faceBlendshapes: false } }),
      ...(options.estimation && {
        estimation: { model: options.lab ? 'lab-v1' : 'course-v1' },
      }),
    },
  });
  const study = StudyResponse.parse(created.body).study;
  const [condition] = ConditionListResponse.parse(
    (await app.request('GET', `/api/studies/${study.id}/conditions`, { cookie })).body,
  ).conditions;
  const patched = await app.request('PATCH', `/api/conditions/${condition?.id ?? ''}`, {
    cookie,
    body: {
      ...(options.groupSize && { groupSize: options.groupSize }),
      support: { ...DEFAULT_SUPPORT, ...options.support },
    },
  });
  expect(patched.status).toBe(200);
  const opened = await app.request('PATCH', `/api/studies/${study.id}`, {
    cookie,
    body: { status: 'active' },
  });
  expect(opened.status).toBe(200);
  return study;
}

async function join(study: { joinCode: string; mode: string }) {
  const choices = study.mode === 'lab' ? { face: true, mouse: true } : {};
  const joined = JoinResponse.parse(
    (
      await app.request('POST', '/api/participants', {
        body: { joinCode: study.joinCode, consentVersion: 1, choices },
      })
    ).body,
  );
  const start = StartSessionResponse.parse(
    (await app.request('POST', '/api/sessions', { token: joined.token, body: { client } })).body,
  );
  return { token: joined.token, participantId: joined.participantId, session: start.session };
}

/** A participant in a session of a new open study. */
async function inSession(options: Parameters<typeof openStudy>[0]) {
  const study = await openStudy(options);
  const p = await join(study);
  const ids: SampleIds = {
    studyId: study.id,
    sessionId: p.session.id,
    participantId: p.participantId,
  };
  const send = async (events: ClientEvent[]) => {
    const res = await app.request('POST', '/api/events', { token: p.token, body: { events } });
    expect(res.body).toMatchObject({ rejected: 0 });
  };
  const poll = async (sessionMs: number) => {
    const res = await app.request('POST', `/api/sessions/${p.session.id}/support`, {
      token: p.token,
      body: { sessionMs },
    });
    expect(res.status).toBe(200);
    return SupportPollResponse.parse(res.body).hints;
  };
  return { ids, send, poll, sessionId: p.session.id };
}

const estimatesOf = (sessionId: string) =>
  app.database.collections.events
    .find<{
      clientMono: number;
      source: string;
      groupId?: string;
      payload: PayloadOf<'state.estimate'>;
    }>({ sessionId, type: 'state.estimate' }, { sort: { clientMono: 1 } })
    .toArray();

const run = (ids: SampleIds, ms: number, taskId = 'py-variables'): ClientEvent[] => {
  const runId = newId();
  return [
    {
      ...sampleEvent('code.run', ids, ms),
      payload: { ...SAMPLE_PAYLOADS['code.run'], taskId, runId },
    },
    {
      ...sampleEvent('test.result', ids, ms),
      payload: { ...SAMPLE_PAYLOADS['test.result'], taskId, runId },
    },
  ];
};

describe('state estimates', () => {
  it('asks the study’s model once a minute, from minute 1, with the course features', async () => {
    const p = await inSession({ estimation: true });
    await p.send([
      sampleEvent('task.open', p.ids, 0),
      ...[70, 80, 90].flatMap((t) => run(p.ids, t * S)),
    ]);

    await p.poll(30 * S);
    expect(ml.requests).toEqual([]);
    await p.poll(61 * S);
    await p.poll(66 * S);
    expect(ml.requests).toHaveLength(1);
    expect(ml.requests[0]).toMatchObject({ model: 'course-v1', mode: 'course' });
    expect(Object.keys(ml.requests[0]?.features ?? {}).sort()).toEqual([...COURSE_FEATURES].sort());
    // At the start of minute 1 nothing had been run yet.
    expect(ml.requests[0]?.features).toMatchObject({ minutesOnTask: 1, runs5m: 0 });

    await p.poll(125 * S);
    expect(ml.requests[1]?.features).toMatchObject({
      minutesOnTask: 2,
      runs5m: 3,
      errorRuns5m: 3,
      failedRunsInARow: 3,
    });
    const stored = await estimatesOf(p.sessionId);
    expect(stored).toHaveLength(2);
    expect(stored[1]).toMatchObject({
      source: 'server',
      clientMono: 120 * S,
      payload: {
        taskId: 'py-variables',
        model: { id: 'course-v1', version: MODEL.version, synthetic: true },
        state: 'struggling',
        probability: 0.9,
        features: ml.requests[1]?.features,
      },
    });
    expect(stored[1]?.payload.error).toBeUndefined();
  });

  it('stores an unknown estimate, with the error, when the service is down', async () => {
    const p = await inSession({ estimation: true });
    await p.send([sampleEvent('task.open', p.ids, 0)]);
    ml.down = true;
    await p.poll(61 * S);
    const [stored] = await estimatesOf(p.sessionId);
    expect(stored?.payload).toMatchObject({
      model: { id: 'course-v1' },
      state: 'unknown',
      error: 'unavailable: The ML service could not be reached.',
    });
    expect(stored?.payload.probability).toBeUndefined();
    expect(stored?.payload.model.version).toBeUndefined();
  });

  it('makes none in studies without estimation', async () => {
    const p = await inSession({ estimation: false });
    await p.send([sampleEvent('task.open', p.ids, 0)]);
    await p.poll(61 * S);
    expect(ml.requests).toEqual([]);
    expect(await estimatesOf(p.sessionId)).toEqual([]);
  });

  it('skips a minute in which the task on screen opened', async () => {
    const p = await inSession({ estimation: true });
    await p.send([
      sampleEvent('task.open', p.ids, 0),
      {
        ...sampleEvent('task.open', p.ids, 70 * S),
        payload: { ...SAMPLE_PAYLOADS['task.open'], taskId: 'py-strings' },
      },
    ]);
    await p.poll(75 * S);
    expect(ml.requests).toEqual([]);
    await p.poll(121 * S);
    const [stored] = await estimatesOf(p.sessionId);
    expect(stored).toMatchObject({ clientMono: 120 * S, payload: { taskId: 'py-strings' } });
  });

  it('gives a hint once the model says struggling twice in a row', async () => {
    const rule = { kind: 'estimated_state', minProbability: 0.7, inARow: 2 } as const;
    const p = await inSession({ estimation: true, support: { type: 'scripted', rules: [rule] } });
    await p.send([sampleEvent('task.open', p.ids, 0)]);

    ml.probability = 0.6;
    expect(await p.poll(61 * S)).toEqual([]);
    ml.probability = 0.9;
    expect(await p.poll(121 * S)).toEqual([]);
    const [hint] = await p.poll(181 * S);
    expect(hint).toMatchObject({
      kind: 'task',
      hintIndex: 1,
      why: 'An estimate from your recent runs and check-ins suggested you might be stuck',
    });
    const [trigger] = await app.database.collections.events
      .find<{ clientMono: number; payload: PayloadOf<'support.trigger'> }>({
        sessionId: p.sessionId,
        type: 'support.trigger',
      })
      .toArray();
    expect(trigger).toMatchObject({
      clientMono: 180 * S,
      payload: { rule: 'estimated_state', outcome: 'delivered' },
    });
  });
});

/** A webcam and a mouse window, logged at `ms`. */
const windows = (ids: SampleIds, ms: number): ClientEvent[] => [
  {
    ...sampleEvent('signal.face', ids, ms),
    payload: { ...SAMPLE_PAYLOADS['signal.face'], windowStartMono: ms - 5 * S },
  },
  {
    ...sampleEvent('signal.mouse', ids, ms),
    payload: { ...SAMPLE_PAYLOADS['signal.mouse'], windowStartMono: ms - 5 * S },
  },
];

describe('state estimates in a lab study', () => {
  it('give a lab model the last minute of webcam and mouse windows too', async () => {
    const p = await inSession({ estimation: true, lab: true });
    await p.send([
      sampleEvent('task.open', p.ids, 0),
      ...windows(p.ids, 50 * S),
      ...windows(p.ids, 55 * S),
      // After the minute's start: read by the next estimate, not this one.
      ...windows(p.ids, 60 * S),
    ]);
    await p.poll(61 * S);
    expect(ml.requests).toHaveLength(1);
    expect(ml.requests[0]).toMatchObject({ model: 'lab-v1', mode: 'lab' });
    expect(Object.keys(ml.requests[0]?.features ?? {}).sort()).toEqual([...LAB_FEATURES].sort());
    // Two windows of 5 s: 2 blinks, 830 px and 1 click each.
    expect(ml.requests[0]?.features).toMatchObject({
      minutesOnTask: 1,
      faceShare: 0.98,
      eyeOpenness: 0.29,
      blinksPerMin: 24,
      mouseTravel: 9960,
      mouseClicks: 12,
      mouseIdleShare: 0.6,
    });
    const [stored] = await estimatesOf(p.sessionId);
    expect(stored?.payload.features).toEqual(ml.requests[0]?.features);
  });

  it('are unknown, without asking the service, in a minute with no windows', async () => {
    const p = await inSession({ estimation: true, lab: true });
    await p.send([sampleEvent('task.open', p.ids, 0)]);
    await p.poll(61 * S);
    expect(ml.requests).toEqual([]);
    const [stored] = await estimatesOf(p.sessionId);
    expect(stored?.payload).toMatchObject({
      model: { id: 'lab-v1' },
      state: 'unknown',
      error: 'no_signals: no webcam or mouse windows in the last minute',
    });
    expect(Object.keys(stored?.payload.features ?? {}).sort()).toEqual([...COURSE_FEATURES].sort());
  });
});

describe('state estimates in a group', () => {
  it('reads the group’s runs and each member’s own check-ins', async () => {
    const study = await openStudy({ estimation: true, groupSize: 2 });
    const a = await join(study);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const b = await join(study);
    const group = await formGroup(
      app.database.collections,
      [a.session.id, b.session.id],
      new Date(),
    );
    if (!group) throw new Error('no group');
    type Member = typeof a;
    const at = (m: Member, seconds: number): number =>
      group.formedAt.getTime() - Date.parse(m.session.startedAt) + seconds * S;
    const ids = (m: Member) => ({
      studyId: study.id,
      sessionId: m.session.id,
      participantId: m.participantId,
      groupId: group._id,
    });
    const send = async (m: Member, events: ClientEvent[]) => {
      const withGroup = events.map((e) => ({ ...e, groupId: group._id }));
      const res = await app.request('POST', '/api/events', {
        token: m.token,
        body: { events: withGroup },
      });
      expect(res.body).toMatchObject({ rejected: 0 });
    };
    const poll = async (m: Member, seconds: number) => {
      const res = await app.request('POST', `/api/sessions/${m.session.id}/support`, {
        token: m.token,
        body: { sessionMs: at(m, seconds) },
      });
      expect(res.status).toBe(200);
    };

    await send(a, [sampleEvent('task.open', ids(a), at(a, 0))]);
    await send(b, [sampleEvent('task.open', ids(b), at(b, 0))]);
    // Amber runs twice and answers a check-in; Violet does neither.
    await send(b, [
      ...run(ids(b), at(b, 70)),
      ...run(ids(b), at(b, 80)),
      sampleEvent('checkin.response', ids(b), at(b, 90)),
    ]);
    await poll(a, 125);
    await poll(b, 125);
    const [mine] = await estimatesOf(a.session.id);
    const [theirs] = await estimatesOf(b.session.id);
    expect(mine?.groupId).toBe(group._id);
    expect(mine?.payload.features).toMatchObject({ runs5m: 2, checkinConfused: 0 });
    expect(theirs?.payload.features).toMatchObject({ runs5m: 2, checkinConfused: 1 });
  });
});

describe('GET /ml/models', () => {
  it('lists the service’s models and cards, or says it is not available', async () => {
    const { cookie: viewer } = await app.login('viewer');
    const listed = MlModelsResponse.parse(
      (await app.request('GET', '/api/ml/models', { cookie: viewer })).body,
    );
    expect(listed).toEqual({ available: true, models: [MODEL] });
    ml.down = true;
    const down = await app.request('GET', '/api/ml/models', { cookie: viewer });
    expect(down.body).toEqual({ available: false, models: [] });
    expect((await app.request('GET', '/api/ml/models')).status).toBe(401);
  });
});
