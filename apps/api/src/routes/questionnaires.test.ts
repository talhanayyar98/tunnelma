import type { QuestionnaireInput } from '@tunnelma/shared';
import {
  ApiError,
  DEFAULT_CONSENT_TEXT,
  JoinResponse,
  ProgressResponse,
  QUESTIONNAIRE_TEMPLATES,
  QuestionnaireListResponse,
  QuestionnaireResponse,
  QuestionnaireSubmitResponse,
  StartSessionResponse,
  StudyResponse,
} from '@tunnelma/shared';
import { strFromU8, unzipSync } from 'fflate';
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

const client = {
  browser: 'Firefox 145',
  os: 'Linux',
  viewportWidth: 1280,
  viewportHeight: 800,
  timezoneOffsetMin: -120,
  language: 'en-GB',
};

function questionnaire(
  title: string,
  when: QuestionnaireInput['when'],
  sessions: number[] | null = null,
): QuestionnaireInput {
  return {
    title,
    when,
    sessions,
    instructions: 'How did it go?',
    items: [
      {
        type: 'likert',
        id: 'mood',
        text: 'How do you feel?',
        required: true,
        min: 1,
        max: 5,
        step: 1,
        minLabel: 'Bad',
        maxLabel: 'Good',
        subscale: null,
        reverse: false,
      },
      { type: 'text', id: 'notes', text: 'Anything else?', required: false, maxLength: 200 },
    ],
  };
}

async function newStudy(sessions: number) {
  const res = await app.request('POST', '/api/studies', {
    cookie,
    body: {
      title: `Questionnaires ${String(sessions)}`,
      mode: 'course',
      consentText: DEFAULT_CONSENT_TEXT,
      schedule: Array.from({ length: sessions }, (_, i) => ({
        title: `Session ${String(i + 1)}`,
        taskSetId: setId,
        opensAt: null,
        minGapHours: null,
      })),
    },
  });
  return StudyResponse.parse(res.body).study;
}

async function add(studyId: string, input: QuestionnaireInput) {
  const res = await app.request('POST', `/api/studies/${studyId}/questionnaires`, {
    cookie,
    body: input,
  });
  expect(res.status).toBe(201);
  return QuestionnaireResponse.parse(res.body).questionnaire;
}

async function join(joinCode: string) {
  const joined = JoinResponse.parse(
    (
      await app.request('POST', '/api/participants', {
        body: { joinCode, consentVersion: 1, choices: {} },
      })
    ).body,
  );
  const token = joined.token;
  return {
    start: async () => {
      const res = await app.request('POST', '/api/sessions', { token, body: { client } });
      return res.status < 300 ? StartSessionResponse.parse(res.body) : ApiError.parse(res.body);
    },
    end: (sessionId: string) =>
      app.request('POST', `/api/sessions/${sessionId}/end`, {
        token,
        body: { reason: 'finished' },
      }),
    progress: async () =>
      ProgressResponse.parse((await app.request('GET', '/api/participants/me', { token })).body),
    answer: (sessionId: string, questionnaireId: string, answers: unknown[], version = 1) =>
      app.request('POST', `/api/sessions/${sessionId}/questionnaires`, {
        token,
        body: { questionnaireId, version, answers, durationMs: 12_000 },
      }),
  };
}

const GOOD = [
  { itemId: 'mood', value: 4 },
  { itemId: 'notes', text: '  fine  ' },
];

describe('questionnaires for researchers', () => {
  it('creates, lists, edits in place while unanswered, and deletes', async () => {
    const study = await newStudy(2);
    const tlx = QUESTIONNAIRE_TEMPLATES[0]?.questionnaire;
    if (!tlx) throw new Error('No template.');
    const first = await add(study.id, tlx);
    const second = await add(study.id, { ...questionnaire('Before', 'pre', [2, 1, 2]) });
    expect([first.order, second.order]).toEqual([0, 1]);
    expect(second.sessions).toEqual([1, 2]);
    expect((await add(study.id, questionnaire('End', 'end', [1]))).sessions).toBeNull();

    const listed = await app.request('GET', `/api/studies/${study.id}/questionnaires`, {
      cookie,
    });
    expect(QuestionnaireListResponse.parse(listed.body).questionnaires.map((q) => q.title)).toEqual(
      ['Workload', 'Before', 'End'],
    );

    const edited = await app.request('PUT', `/api/questionnaires/${second.id}`, {
      cookie,
      body: { ...questionnaire('Before you start', 'pre'), instructions: 'Changed.' },
    });
    expect(edited.status).toBe(200);
    const after = QuestionnaireResponse.parse(edited.body).questionnaire;
    expect(after.title).toBe('Before you start');
    expect(after.sessions).toBeNull();
    expect(after.versions.map((v) => [v.version, v.instructions])).toEqual([[1, 'Changed.']]);

    const bad = await app.request('POST', `/api/studies/${study.id}/questionnaires`, {
      cookie,
      body: { ...questionnaire('Bad', 'post'), items: [] },
    });
    expect(bad.status).toBe(400);

    expect(
      (await app.request('DELETE', `/api/questionnaires/${first.id}`, { cookie })).status,
    ).toBe(204);
    const audit = await app.database.collections.audit
      .find({ studyId: study.id, action: { $regex: '^questionnaire' } })
      .sort({ at: 1, _id: 1 })
      .toArray();
    expect(audit.map((a) => a.action)).toEqual([
      'questionnaire.create',
      'questionnaire.create',
      'questionnaire.create',
      'questionnaire.update',
      'questionnaire.delete',
    ]);
    expect(audit[3]?.details).toBe('title: Before → Before you start, sessions, instructions');
  });
});

describe('questionnaires for participants', () => {
  it('asks pre ones before the tasks, post ones after, and the end one after the last session', async () => {
    const study = await newStudy(2);
    const pre = await add(study.id, questionnaire('Before', 'pre', [1]));
    const post = await add(study.id, questionnaire('After', 'post'));
    const end = await add(study.id, questionnaire('End', 'end'));
    await app.request('PATCH', `/api/studies/${study.id}`, { cookie, body: { status: 'active' } });
    const p = await join(study.joinCode);

    const one = await p.start();
    if ('error' in one) throw new Error(one.error.message);
    const sessionId = one.session.id;
    expect(one.questionnaires.map((q) => q.title)).toEqual(['Before']);

    const missing = await p.answer(sessionId, pre.id, [{ itemId: 'notes', text: 'x' }]);
    expect(missing.status).toBe(400);
    expect(ApiError.parse(missing.body).error).toMatchObject({
      code: 'invalid_answers',
      details: { problems: [{ itemId: 'mood', problem: 'Please answer this.' }] },
    });
    const stored = await p.answer(sessionId, pre.id, GOOD);
    expect(stored.status).toBe(201);
    expect(QuestionnaireSubmitResponse.parse(stored.body).stored).toBe(true);
    // Sent again after a lost response: nothing more is stored.
    const again = await p.answer(sessionId, pre.id, GOOD);
    expect(again.status).toBe(200);
    expect(QuestionnaireSubmitResponse.parse(again.body).stored).toBe(false);

    const event = await app.database.collections.events.findOne({
      sessionId,
      type: 'questionnaire.response',
    });
    expect(event).toMatchObject({
      source: 'server',
      payload: {
        questionnaireId: pre.id,
        version: 1,
        when: 'pre',
        answers: [
          { itemId: 'mood', value: 4 },
          { itemId: 'notes', text: 'fine' },
        ],
        durationMs: 12_000,
      },
    });

    // A reload continues the session without asking again; post ones wait until it ends.
    const resumed = await p.start();
    expect('error' in resumed ? resumed.error.code : resumed.questionnaires).toEqual([]);
    expect((await p.answer(sessionId, post.id, GOOD)).status).toBe(409);

    await p.end(sessionId);
    expect((await p.progress()).pending).toMatchObject({
      sessionId,
      sessionIndex: 1,
      questionnaires: [{ questionnaireId: post.id, title: 'After' }],
    });
    const blocked = await p.start();
    expect('error' in blocked && blocked.error.code).toBe('questionnaire_pending');

    expect((await p.answer(sessionId, post.id, GOOD)).status).toBe(201);
    expect((await p.progress()).pending).toBeNull();

    const two = await p.start();
    if ('error' in two) throw new Error(two.error.message);
    expect(two.session.index).toBe(2);
    expect(two.questionnaires).toEqual([]);
    // Session 1's questionnaires can't be answered once session 2 has started.
    expect((await p.answer(sessionId, pre.id, GOOD)).status).toBe(409);

    await p.end(two.session.id);
    expect((await p.progress()).pending?.questionnaires.map((q) => q.title)).toEqual([
      'After',
      'End',
    ]);
    expect((await p.answer(two.session.id, end.id, GOOD)).status).toBe(201);
    expect((await p.answer(two.session.id, post.id, GOOD)).status).toBe(201);
    expect((await p.progress()).pending).toBeNull();
  });

  it('versions changes once answered, keeps answered ones, and skips ones added later', async () => {
    const study = await newStudy(1);
    const post = await add(study.id, questionnaire('After', 'post'));
    await app.request('PATCH', `/api/studies/${study.id}`, { cookie, body: { status: 'active' } });
    const p = await join(study.joinCode);
    const one = await p.start();
    if ('error' in one) throw new Error(one.error.message);
    await p.end(one.session.id);
    expect((await p.answer(one.session.id, post.id, GOOD)).status).toBe(201);

    // Added after the session ended: not asked about it.
    await add(study.id, questionnaire('Late', 'end'));
    expect((await p.progress()).pending).toBeNull();

    const edited = await app.request('PUT', `/api/questionnaires/${post.id}`, {
      cookie,
      body: { ...questionnaire('After', 'post'), instructions: 'New wording.' },
    });
    expect(
      QuestionnaireResponse.parse(edited.body).questionnaire.versions.map((v) => v.version),
    ).toEqual([1, 2]);
    const removed = await app.request('DELETE', `/api/questionnaires/${post.id}`, { cookie });
    expect(removed.status).toBe(409);
    expect(ApiError.parse(removed.body).error.code).toBe('questionnaire_in_use');
  });
});

/** Rows of a CSV file without quoted fields, keyed by its header. */
function csvRows(text: string): Record<string, string>[] {
  const [header = '', ...lines] = text.trim().split('\n');
  expect(text).not.toContain('"');
  const names = header.split(',');
  return lines.map((line) => {
    const cells = line.split(',');
    return Object.fromEntries(names.map((name, i) => [name, cells[i] ?? '']));
  });
}

describe('questionnaires in the export', () => {
  const scale = (id: string, reverse: boolean) => ({
    type: 'likert' as const,
    id,
    text: `How ${id} were you?`,
    required: true,
    min: 1,
    max: 5,
    step: 1,
    minLabel: 'Not at all',
    maxLabel: 'Very',
    subscale: 'mood',
    reverse,
  });

  it('holds the codebook, every answer and the subscale scores', async () => {
    const study = await newStudy(1);
    const after = await add(study.id, {
      ...questionnaire('After', 'post'),
      items: [
        scale('calm', false),
        scale('tense', true),
        { type: 'text', id: 'notes', text: 'Anything else?', required: false, maxLength: 200 },
      ],
    });
    await app.request('PATCH', `/api/studies/${study.id}`, { cookie, body: { status: 'active' } });
    const p = await join(study.joinCode);
    const one = await p.start();
    if ('error' in one) throw new Error(one.error.message);
    await p.end(one.session.id);
    const answers = [
      { itemId: 'calm', value: 4 },
      { itemId: 'tense', value: 2 },
      { itemId: 'notes', text: 'fine' },
    ];
    expect((await p.answer(one.session.id, after.id, answers)).status).toBe(201);

    const res = await fetch(`${app.base}/api/studies/${study.id}/export`, { headers: { cookie } });
    const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const table = (name: string) => {
      const file = files[name];
      if (!file) throw new Error(`Missing ${name}`);
      return csvRows(strFromU8(file));
    };

    expect(table('questionnaire_items.csv')).toEqual([
      expect.objectContaining({ itemId: 'calm', version: '1', subscale: 'mood', reverse: 'false' }),
      expect.objectContaining({ itemId: 'tense', position: '2', reverse: 'true', max: '5' }),
      expect.objectContaining({ itemId: 'notes', type: 'text', maxLength: '200', reverse: '' }),
    ]);
    const response = {
      questionnaireId: after.id,
      version: '1',
      when: 'post',
      sessionId: one.session.id,
      session: '1',
    };
    expect(table('questionnaire_answers.csv')).toEqual([
      expect.objectContaining({ ...response, itemId: 'calm', value: '4', text: '' }),
      expect.objectContaining({ ...response, itemId: 'tense', value: '2' }),
      expect.objectContaining({ ...response, itemId: 'notes', value: '', text: 'fine' }),
    ]);
    // tense is reverse-scored: 1 + 5 - 2 = 4.
    expect(table('questionnaire_scores.csv')).toEqual([
      expect.objectContaining({ ...response, subscale: 'mood', mean: '4', answered: '2' }),
    ]);
    expect(table('session_summary.csv')).toEqual([
      expect.objectContaining({
        sessionId: one.session.id,
        participantCode: 'P001',
        session: '1',
        status: 'ended',
        endReason: 'finished',
        tasks: '1',
        runs: '0',
        hintsShown: '0',
      }),
    ]);
    expect(table('schedule.csv')).toEqual([
      expect.objectContaining({ session: '1', title: 'Session 1', position: '1' }),
    ]);
  });
});
