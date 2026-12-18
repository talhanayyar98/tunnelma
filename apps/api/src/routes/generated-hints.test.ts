/**
 * Generated hints end to end in the API, with the fake model: written in the background, given
 * through the support poll, every request logged, and a scripted hint whenever the model cannot
 * give a usable one in time (BUILD_SPEC §6.4).
 */
import type { ClientEvent, LlmSettings, PayloadOf, SupportRule } from '@tunnelma/shared';
import {
  ConditionListResponse,
  DEFAULT_CHECKIN_CONFIG,
  DEFAULT_CONSENT_TEXT,
  DEFAULT_LLM_SETTINGS,
  DEFAULT_SUPPORT,
  JoinResponse,
  LlmPromptsResponse,
  LlmProvidersResponse,
  LlmTryResponse,
  LlmUsageResponse,
  newId,
  StartSessionResponse,
  StudyResponse,
  SupportPollResponse,
} from '@tunnelma/shared';
import type { SampleIds } from '@tunnelma/shared/testing';
import { SAMPLE_PAYLOADS, sampleEvent } from '@tunnelma/shared/testing';
import { strFromU8, unzipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { formGroup } from '../services/groups';
import { FAKE_HINT_EN, FAKE_MODEL } from '../services/llm/fake';
import { systemSha256 } from '../services/llm/prompts';
import { triggerIds } from '../services/support/engine';
import { deleteWithdrawnData, withdraw } from '../services/withdrawal';
import type { TestApp } from '../test/app';
import { startTestApp } from '../test/app';
import { parseCsv } from '../export/csv';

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
const LLM: LlmSettings = { ...DEFAULT_LLM_SETTINGS, provider: 'fake', timeoutSec: 2 };
/** A check-in option whose id and label must never reach the model. */
const MARKER = { id: 'zebra-marker', label: 'Zebra marker label' };
const SOLUTION_LINE = 'minutes_per_day = hours_per_day * minutes_per_hour';

interface Setup {
  llm?: Partial<LlmSettings>;
  rules?: SupportRule[];
  groupSize?: number;
}

/** An open study with one `llm` condition. */
async function openStudy(setup: Setup = {}) {
  const created = await app.request('POST', '/api/studies', {
    cookie,
    body: {
      title: 'Generated hints',
      mode: 'course',
      consentText: DEFAULT_CONSENT_TEXT,
      schedule: [{ title: 'Session 1', taskSetId: setId, opensAt: null, minGapHours: null }],
      checkins: { ...DEFAULT_CHECKIN_CONFIG, items: [...DEFAULT_CHECKIN_CONFIG.items, MARKER] },
      llm: { ...LLM, ...setup.llm },
    },
  });
  const study = StudyResponse.parse(created.body).study;
  const [condition] = ConditionListResponse.parse(
    (await app.request('GET', `/api/studies/${study.id}/conditions`, { cookie })).body,
  ).conditions;
  await app.request('PATCH', `/api/conditions/${condition?.id ?? ''}`, {
    cookie,
    body: {
      groupSize: setup.groupSize ?? 1,
      support: { ...DEFAULT_SUPPORT, type: 'llm', ...(setup.rules && { rules: setup.rules }) },
    },
  });
  const opened = await app.request('PATCH', `/api/studies/${study.id}`, {
    cookie,
    body: { status: 'active' },
  });
  expect(opened.status).toBe(200);
  return study;
}

async function join(study: { joinCode: string; id: string }) {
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
  const send = async (events: ClientEvent[]) => {
    const res = await app.request('POST', '/api/events', { token: joined.token, body: { events } });
    expect(res.body).toMatchObject({ rejected: 0 });
  };
  const poll = async (sessionMs: number) => {
    const res = await app.request('POST', `/api/sessions/${start.session.id}/support`, {
      token: joined.token,
      body: { sessionMs },
    });
    expect(res.status).toBe(200);
    return SupportPollResponse.parse(res.body).hints;
  };
  /** Polls until the hint is written: the first poll starts it. */
  const hintsAt = async (sessionMs: number) => {
    await poll(sessionMs);
    await app.idle();
    return poll(sessionMs);
  };
  const calls = () =>
    app.database.collections.events
      .find<{ sessionId: string; payload: PayloadOf<'llm.call'> }>({
        sessionId: start.session.id,
        type: 'llm.call',
      })
      .sort({ 'payload.attempt': 1 })
      .toArray();
  return { ids, send, poll, hintsAt, calls, joined, session: start.session };
}

/** The task opened at 0; the code as it was at the runs; three failed runs at 70, 80 and 90 s. */
function failing(ids: SampleIds, code: string): ClientEvent[] {
  return [
    sampleEvent('task.open', ids, 0),
    {
      ...sampleEvent('code.snapshot', ids, 69 * S),
      payload: { taskId: 'py-variables', docVersion: 4, reason: 'run', code },
    },
    ...[70, 80, 90].flatMap((t): ClientEvent[] => {
      const runId = newId();
      return [
        {
          ...sampleEvent('code.run', ids, t * S),
          payload: { ...SAMPLE_PAYLOADS['code.run'], taskId: 'py-variables', runId, status: 'ok' },
        },
        {
          ...sampleEvent('test.result', ids, t * S),
          payload: {
            taskId: 'py-variables',
            runId,
            passed: 0,
            total: 1,
            tests: [
              { name: 'test_minutes', passed: false, message: 'minutes_per_day should be 1440' },
            ],
          },
        },
      ];
    }),
  ];
}

const CODE = 'hours_per_day = 24\nminutes_per_hour = 60\nprint(hours_per_day)\n';

describe('generated hints', () => {
  it('are written by the model, given through the poll, and every request is logged', async () => {
    const p = await join(await openStudy());
    await p.send(failing(p.ids, CODE));
    expect(await p.poll(100 * S)).toEqual([]);
    await app.idle();
    const [hint] = await p.poll(100 * S);
    expect(hint).toMatchObject({
      kind: 'llm',
      hintIndex: 1,
      text: FAKE_HINT_EN,
      why: '3 failed runs in 2 min',
      taskId: 'py-variables',
    });
    expect(hint).not.toHaveProperty('fallback');

    const [call, ...more] = await p.calls();
    expect(more).toEqual([]);
    expect(call?.payload).toMatchObject({
      hintId: hint?.hintId,
      triggerId: hint?.triggerId,
      attempt: 1,
      provider: 'fake',
      model: DEFAULT_LLM_SETTINGS.model,
      promptVersion: 'hint-v1',
      promptSha256: systemSha256('hint-v1', 'solo'),
      temperature: 0.2,
      reply: FAKE_HINT_EN,
      check: 'passed',
    });
    expect(call?.payload.prompt).toContain('print(hours_per_day)');
    expect(call?.payload.prompt).toContain('test_minutes: minutes_per_day should be 1440');
    const [usage] = await app.database.collections.llmUsage
      .find({ studyId: p.ids.studyId })
      .toArray();
    expect(usage).toMatchObject({ hints: 1, calls: 1, failedCalls: 0 });
    expect(usage?.inputTokens).toBeGreaterThan(0);
  });

  it('never put ids, codes, check-in answers or the reference solution into a prompt', async () => {
    const rules: SupportRule[] = [{ kind: 'checkin_answer', itemIds: [MARKER.id] }];
    const p = await join(await openStudy({ rules }));
    const checkinId = newId();
    await p.send([
      sampleEvent('task.open', p.ids, 0),
      {
        ...sampleEvent('code.snapshot', p.ids, 60 * S),
        payload: { taskId: 'py-variables', docVersion: 2, reason: 'interval', code: CODE },
      },
      {
        ...sampleEvent('checkin.shown', p.ids, 69 * S),
        payload: { checkinId, trigger: 'timer', reason: 'Every 5 min', taskId: 'py-variables' },
      },
      {
        ...sampleEvent('checkin.response', p.ids, 70 * S),
        payload: { checkinId, outcome: 'answered', itemId: MARKER.id, rtMs: 900 },
      },
    ]);
    const [hint] = await p.hintsAt(80 * S);
    expect(hint?.why).toBe(`You answered “${MARKER.label}” in a check-in`);
    const [call] = await p.calls();
    const prompt = call?.payload.prompt ?? '';
    expect(prompt).toContain('<reason>The student may be stuck.</reason>');
    const participant = await app.database.collections.participants.findOne({
      _id: p.ids.participantId,
    });
    for (const secret of [
      p.ids.participantId,
      p.ids.sessionId,
      p.ids.studyId,
      participant?.code ?? 'no code',
      MARKER.id,
      MARKER.label,
      'zebra',
      SOLUTION_LINE,
    ]) {
      expect([secret, prompt.toLowerCase().includes(secret.toLowerCase())]).toEqual([
        secret,
        false,
      ]);
    }
  });

  it('fall back to the task’s scripted hint when every reply gives the solution', async () => {
    const p = await join(await openStudy());
    await p.send(failing(p.ids, `${CODE}# fake:solution\n`));
    const [hint] = await p.hintsAt(100 * S);
    expect(hint).toMatchObject({ kind: 'task', hintIndex: 1, fallback: 'rejected' });
    expect(hint?.text).toContain('Which two values give the minutes in a day?');
    expect((await p.calls()).map((c) => [c.payload.attempt, c.payload.check])).toEqual([
      [1, 'code_block'],
      [2, 'code_block'],
    ]);
  });

  it('fall back when the model is too slow', async () => {
    const p = await join(await openStudy());
    await p.send(failing(p.ids, `${CODE}# fake:slow\n`));
    const started = Date.now();
    const [hint] = await p.hintsAt(100 * S);
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(hint).toMatchObject({ kind: 'task', fallback: 'timeout' });
    expect((await p.calls()).map((c) => c.payload.error)).toEqual(['no reply in time']);
  });

  it('fall back without asking the model when paused, over budget or not configured', async () => {
    const c = app.database.collections;
    const paused = await openStudy();
    await app.request('PATCH', `/api/studies/${paused.id}`, {
      cookie,
      body: { llm: { ...LLM, paused: true } },
    });
    const budget = await openStudy({ llm: { tokenBudget: 1_000 } });
    await c.llmUsage.insertOne({
      _id: `${budget.id}:2026-12-01`,
      studyId: budget.id,
      day: '2026-12-01',
      hints: 10,
      calls: 10,
      failedCalls: 0,
      fallbacks: {},
      trials: 0,
      inputTokens: 900,
      outputTokens: 200,
    });
    const gone = await openStudy();
    await c.studies.updateOne({ _id: gone.id }, { $set: { 'llm.provider': 'gemini' } });
    for (const [study, fallback] of [
      [paused, 'paused'],
      [budget, 'budget'],
      [gone, 'not_configured'],
    ] as const) {
      const p = await join(study);
      await p.send(failing(p.ids, CODE));
      expect(await p.hintsAt(100 * S)).toMatchObject([{ kind: 'task', fallback }]);
      expect(await p.calls()).toEqual([]);
    }
  });

  it('finish as interrupted when the writing was cut off by a restart', async () => {
    const p = await join(await openStudy());
    await p.send(failing(p.ids, CODE));
    const session = await app.database.collections.sessions.findOne({ _id: p.session.id });
    if (!session) throw new Error('no session');
    const { triggerId, hintId } = triggerIds(session, 'failed_runs', 90 * S);
    const long = new Date(Date.now() - 10 * 60 * S);
    await app.database.collections.generatedHints.insertOne({
      _id: hintId,
      triggerId,
      studyId: p.ids.studyId,
      scopeId: session._id,
      members: [{ sessionId: session._id, participantId: session.participantId }],
      taskId: 'py-variables',
      rule: 'failed_runs',
      hintIndex: 1,
      at: 90 * S,
      triggeredAt: long,
      status: 'pending',
      kind: null,
      text: null,
      fallback: null,
      callIds: [],
      createdAt: long,
      doneAt: null,
      synthetic: false,
    });
    expect(await p.poll(100 * S)).toMatchObject([
      { hintId, kind: 'task', fallback: 'interrupted' },
    ]);
  });

  it('give the next scripted hint after the task’s hints, then the fixed one', async () => {
    const p = await join(
      await openStudy({ rules: [{ kind: 'failed_runs', count: 2, windowSec: 600 }] }),
    );
    // Cooldown 180 s by default: failures every 200 s give a trigger each time.
    const events: ClientEvent[] = [sampleEvent('task.open', p.ids, 0)];
    for (const t of [70, 80, 280, 290, 490, 500]) {
      const runId = newId();
      events.push(
        {
          ...sampleEvent('code.run', p.ids, t * S),
          payload: { ...SAMPLE_PAYLOADS['code.run'], runId, status: 'error' },
        },
        {
          ...sampleEvent('code.snapshot', p.ids, t * S),
          payload: { taskId: 'py-variables', docVersion: t, reason: 'run', code: '# fake:error\n' },
        },
      );
    }
    await p.send(events);
    const kinds: string[] = [];
    for (const at of [100, 300, 510]) {
      for (const h of await p.hintsAt(at * S)) {
        kinds.push(`${h.kind}:${h.fallback ?? ''}`);
        const shown: ClientEvent = {
          ...sampleEvent('hint.shown', p.ids, at * S),
          payload: { ...h },
        };
        await p.send([shown]);
      }
    }
    expect(kinds).toEqual(['task:error', 'task:error', 'generic:error']);
  });
});

describe('generated hints in a group', () => {
  it('are written once for all members, addressed to the group, and logged in each session', async () => {
    const study = await openStudy({ groupSize: 2 });
    const a = await join(study);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const b = await join(study);
    const group = await formGroup(
      app.database.collections,
      [a.session.id, b.session.id],
      new Date(),
    );
    if (!group) throw new Error('no group');
    const at = (m: typeof a, seconds: number): number =>
      group.formedAt.getTime() - Date.parse(m.session.startedAt) + seconds * S;
    const inGroup = (m: typeof a) => ({ ...m.ids, groupId: group._id });
    const shifted = (m: typeof a, events: ClientEvent[]): ClientEvent[] =>
      events.map((e) => ({ ...e, ...inGroup(m), clientMono: at(m, e.clientMono / S) }));
    // A opens the task and runs twice; B runs once.
    const all = failing(inGroup(a), CODE);
    await a.send(shifted(a, all.slice(0, 6)));
    await b.send(shifted(b, failing(inGroup(b), CODE).slice(6)));

    await Promise.all([a.poll(at(a, 100)), b.poll(at(b, 100))]);
    await app.idle();
    const [hintA] = await a.poll(at(a, 100));
    const [hintB] = await b.poll(at(b, 100));
    expect(hintA).toMatchObject({ kind: 'llm' });
    expect(hintB?.hintId).toBe(hintA?.hintId);
    expect(
      await app.database.collections.generatedHints.countDocuments({ scopeId: group._id }),
    ).toBe(1);
    const [callA] = await a.calls();
    const [callB] = await b.calls();
    expect(callA?.payload.callId).toBe(callB?.payload.callId);
    expect(callA?.payload.promptSha256).toBe(systemSha256('hint-v1', 'group'));

    // A withdraws: their copy goes, the group's hint stays for B.
    const participant = await app.database.collections.participants.findOne({
      _id: a.ids.participantId,
    });
    if (!participant) throw new Error('no participant');
    await withdraw(app.database.collections, participant, null, new Date());
    await deleteWithdrawnData(app.database.collections, new Date());
    expect(await a.calls()).toEqual([]);
    expect(await b.calls()).toHaveLength(1);
    const kept = await app.database.collections.generatedHints.findOne({ scopeId: group._id });
    expect(kept?.members.map((m) => m.participantId)).toEqual([b.ids.participantId]);
  });
});

describe('generated hints for researchers', () => {
  it('list the providers set up on this server and the prompt versions', async () => {
    const providers = await app.request('GET', '/api/llm/providers', { cookie });
    expect(LlmProvidersResponse.parse(providers.body)).toEqual({
      providers: [{ id: 'fake', defaultModel: FAKE_MODEL }],
    });
    const prompts = LlmPromptsResponse.parse(
      (await app.request('GET', '/api/llm/prompts', { cookie })).body,
    ).prompts;
    expect(prompts.map((p) => [p.version, p.sha256.solo])).toEqual([
      ['hint-v1', systemSha256('hint-v1', 'solo')],
    ]);
  });

  it('try a hint with the study’s settings, audited and counted as a trial', async () => {
    const study = await openStudy();
    const body = {
      taskId: 'py-variables',
      code: CODE,
      latest: {
        kind: 'error',
        errorType: 'NameError',
        message: "name 'x' is not defined",
        line: 3,
      },
      audience: 'solo',
      rule: 'failed_runs',
    };
    const { cookie: viewer } = await app.login('viewer');
    const refused = await app.request('POST', `/api/studies/${study.id}/llm/try`, {
      cookie: viewer,
      body,
    });
    expect(refused.status).toBe(403);

    const res = await app.request('POST', `/api/studies/${study.id}/llm/try`, { cookie, body });
    expect(res.status).toBe(200);
    const tried = LlmTryResponse.parse(res.body);
    expect(tried).toMatchObject({ provider: 'fake', hint: FAKE_HINT_EN, fallback: null });
    expect(tried.calls).toHaveLength(1);
    expect(tried.calls[0]?.prompt).toContain("NameError on line 3: name 'x' is not defined");

    const rejected = LlmTryResponse.parse(
      (
        await app.request('POST', `/api/studies/${study.id}/llm/try`, {
          cookie,
          body: { ...body, code: `${CODE}# fake:solution\n` },
        })
      ).body,
    );
    expect(rejected).toMatchObject({ hint: null, fallback: 'rejected' });
    expect(rejected.calls.map((c) => c.check)).toEqual(['code_block', 'code_block']);

    const usage = LlmUsageResponse.parse(
      (await app.request('GET', `/api/studies/${study.id}/llm/usage`, { cookie: viewer })).body,
    );
    expect(usage.days).toMatchObject([{ trials: 2, calls: 3, failedCalls: 2, hints: 0 }]);
    expect(usage.used).toBeGreaterThan(0);
    const entries = await app.database.collections.audit
      .find({ studyId: study.id, action: 'study.llm_try' })
      .toArray();
    expect(entries).toHaveLength(2);
    // Trials are not participant data.
    expect(await app.database.collections.events.countDocuments({ studyId: study.id })).toBe(0);
  });

  it('cannot try a hint before the study has a model', async () => {
    const created = await app.request('POST', '/api/studies', {
      cookie,
      body: { title: 'No model', mode: 'course', consentText: DEFAULT_CONSENT_TEXT },
    });
    const study = StudyResponse.parse(created.body).study;
    const res = await app.request('POST', `/api/studies/${study.id}/llm/try`, {
      cookie,
      body: {
        taskId: 'py-variables',
        code: '',
        latest: null,
        audience: 'solo',
        rule: 'failed_runs',
      },
    });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ error: { code: 'llm_not_set' } });
  });

  it('tell participants who gets their code', async () => {
    const study = await openStudy();
    const info = await app.request('GET', `/api/join/${study.joinCode}`);
    expect(info.body).toMatchObject({ generatedHints: 'fake' });
    const p = await join(study);
    const resumed = await app.request('POST', '/api/sessions', {
      token: p.joined.token,
      body: { client },
    });
    expect(StartSessionResponse.parse(resumed.body).generatedHints).toBe('fake');
  });
});

describe('generated hints in the export', () => {
  it('give one row per hint with the request, reply, model and prompt version', async () => {
    const study = await openStudy();
    const p = await join(study);
    await p.send(failing(p.ids, CODE));
    const [hint] = await p.hintsAt(100 * S);
    if (!hint) throw new Error('no hint');
    await p.send([
      { ...sampleEvent('hint.shown', p.ids, 101 * S), payload: hint },
      {
        ...sampleEvent('hint.rated', p.ids, 105 * S),
        payload: { hintId: hint.hintId, rating: 'helpful' },
      },
      {
        ...sampleEvent('hint.closed', p.ids, 106 * S),
        payload: { hintId: hint.hintId, reason: 'dismissed' },
      },
    ]);

    const res = await fetch(`${app.base}/api/studies/${study.id}/export`, { headers: { cookie } });
    const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const text = (name: string) => strFromU8(files[name] ?? new Uint8Array());
    expect(text('prompts/hint-v1.md')).toContain(systemSha256('hint-v1', 'solo'));
    const rows = parseCsv(text('hints.csv'));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      hintId: hint.hintId,
      sessionId: p.ids.sessionId,
      rule: 'failed_runs',
      kind: 'llm',
      text: FAKE_HINT_EN,
      fallback: '',
      provider: 'fake',
      model: DEFAULT_LLM_SETTINGS.model,
      modelVersion: FAKE_MODEL,
      promptVersion: 'hint-v1',
      attempts: '1',
      reply: FAKE_HINT_EN,
      check: 'passed',
      rating: 'helpful',
      closed: 'dismissed',
      shownMs: String(101 * S),
    });
    const prompt = rows[0]?.prompt ?? '';
    expect(prompt).toContain('print(hours_per_day)');
    for (const id of [p.ids.participantId, p.ids.sessionId, study.id, SOLUTION_LINE]) {
      expect(prompt).not.toContain(id);
    }
  });
});
