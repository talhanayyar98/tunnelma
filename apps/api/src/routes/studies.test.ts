import { createHash } from 'node:crypto';

import type { ScheduledSessionInput, TaskInput } from '@tunnelma/shared';
import {
  ApiError,
  ConditionListResponse,
  ConditionResponse,
  DEFAULT_CHECKIN_CONFIG,
  DEFAULT_CONSENT_TEXT,
  DEFAULT_LLM_SETTINGS,
  DEFAULT_SUPPORT,
  defaultCheckinConfig,
  JoinCode,
  StudyListResponse,
  StudyResponse,
  TaskListResponse,
  TaskVersionsResponse,
} from '@tunnelma/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { auditEntries } from '../services/audit';
import type { TestApp } from '../test/app';
import { startTestApp } from '../test/app';

let app: TestApp;
let cookie: string;
let setId: string;
beforeAll(async () => {
  app = await startTestApp();
  ({ cookie } = await app.login('researcher'));
  setId = await app.taskSet(cookie, ['py-variables', 'py-loops']);
});
afterAll(() => app.close());

const session = (overrides: Partial<ScheduledSessionInput> = {}): ScheduledSessionInput => ({
  title: 'Week 1',
  taskSetId: setId,
  opensAt: null,
  minGapHours: null,
  ...overrides,
});

const newStudy = (schedule: ScheduledSessionInput[] = [session()]) => ({
  title: 'Intro Python, autumn',
  mode: 'course',
  consentText: DEFAULT_CONSENT_TEXT,
  schedule,
});

async function create(body: object = newStudy()) {
  const res = await app.request('POST', '/api/studies', { cookie, body });
  expect(res.status).toBe(201);
  return StudyResponse.parse(res.body).study;
}

const patch = (id: string, body: object) =>
  app.request('PATCH', `/api/studies/${id}`, { cookie, body });

const code = (body: unknown) => ApiError.parse(body).error.code;

describe('studies', () => {
  it('creates a draft with a join code, consent version 1, default check-ins and a condition', async () => {
    const study = await create();
    expect(study).toMatchObject({
      status: 'draft',
      mode: 'course',
      schedule: [{ title: 'Week 1', taskSetId: setId, tasks: [] }],
      assignment: { method: 'block', blockSize: null },
      openedAt: null,
      closedAt: null,
    });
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
      { name: 'No support', support: { ...DEFAULT_SUPPORT, type: 'none' }, groupSize: 1 },
    ]);
  });

  it('starts with one empty session, and refuses unknown task sets', async () => {
    const { schedule: _schedule, ...plain } = newStudy();
    const study = await create(plain);
    expect(study.schedule).toEqual([
      { title: 'Session 1', taskSetId: null, opensAt: null, minGapHours: null, tasks: [] },
    ]);
    const unknown = await app.request('POST', '/api/studies', {
      cookie,
      body: newStudy([session({ taskSetId: '01938f7e-8c1a-7b3e-9f2a-1c2d3e4f5a6b' })]),
    });
    expect([unknown.status, code(unknown.body)]).toEqual([400, 'unknown_task_set']);
  });

  it('keeps every consent version and adds one only when the text changes', async () => {
    const study = await create();
    await patch(study.id, { consentText: DEFAULT_CONSENT_TEXT, title: 'Renamed' });
    const changed = StudyResponse.parse(
      (await patch(study.id, { consentText: 'New text.' })).body,
    ).study;
    expect(changed.title).toBe('Renamed');
    expect(changed.consentVersions.map((v) => v.version)).toEqual([1, 2]);
    expect(changed.consentVersions[0]?.text).toBe(DEFAULT_CONSENT_TEXT);
    expect(changed.consentVersions[1]?.text).toBe('New text.');
  });

  it('locks the mode and the assignment once the study opens', async () => {
    const study = await create();
    expect((await patch(study.id, { mode: 'lab' })).status).toBe(200);
    await patch(study.id, { status: 'active' });
    const mode = await patch(study.id, { mode: 'course' });
    expect([mode.status, code(mode.body)]).toEqual([409, 'mode_locked']);
    const assignment = await patch(study.id, { assignment: { method: 'random', blockSize: null } });
    expect([assignment.status, code(assignment.body)]).toEqual([409, 'assignment_locked']);
  });

  it('starts in the language participants will see, English unless chosen', async () => {
    expect((await create()).language).toBe('en');
    const { schedule: _schedule, ...plain } = newStudy();
    const finnish = await create({ ...plain, language: 'fi' });
    expect(finnish.language).toBe('fi');
    expect(finnish.checkins).toEqual(defaultCheckinConfig('fi'));
    expect(finnish.schedule[0]?.title).toBe('Istunto 1');
  });

  it('changes the language only before opening, taking generated hints along', async () => {
    const study = await create();
    const llm = { ...DEFAULT_LLM_SETTINGS, provider: 'fake' as const };
    await patch(study.id, { llm });
    const finnish = StudyResponse.parse((await patch(study.id, { language: 'fi' })).body).study;
    expect([finnish.language, finnish.llm?.language]).toEqual(['fi', 'fi']);
    // Hints set in the same change keep the language they were given.
    await patch(study.id, { language: 'en', llm: { ...llm, language: 'fi' } });
    const english = StudyResponse.parse((await patch(study.id, { language: 'en' })).body).study;
    expect([english.language, english.llm?.language]).toEqual(['en', 'fi']);

    await patch(study.id, { status: 'active' });
    const locked = await patch(study.id, { language: 'fi' });
    expect([locked.status, code(locked.body)]).toEqual([409, 'language_locked']);
    expect((await patch(study.id, { language: 'en' })).status).toBe(200);
  });

  it('opens only with tasks in every session, and fixes their versions then', async () => {
    const study = await create(
      newStudy([session(), session({ title: 'Week 2', taskSetId: null })]),
    );
    const early = await patch(study.id, { status: 'active' });
    expect([early.status, code(early.body)]).toEqual([409, 'not_ready']);
    expect(ApiError.parse(early.body).error.message).toContain('session 2');

    await patch(study.id, { schedule: [session(), session({ title: 'Week 2' })] });
    const opened = StudyResponse.parse((await patch(study.id, { status: 'active' })).body).study;
    const { tasks } = TaskListResponse.parse(
      (await app.request('GET', '/api/tasks', { cookie })).body,
    );
    const latest = (id: string) => tasks.find((t) => t.id === id)?.version;
    expect(opened.openedAt).not.toBeNull();
    expect(opened.schedule[1]?.tasks).toEqual([
      { id: 'py-variables', version: latest('py-variables') },
      { id: 'py-loops', version: latest('py-loops') },
    ]);
  });

  it('keeps an open study’s sessions, but lets it add sessions and change their rules', async () => {
    const study = await create();
    await patch(study.id, { status: 'active' });
    const otherSet = await app.taskSet(cookie, ['py-lists']);
    const swap = await patch(study.id, { schedule: [session({ taskSetId: otherSet })] });
    expect([swap.status, code(swap.body)]).toEqual([409, 'schedule_locked']);
    const remove = await patch(study.id, { schedule: [] });
    expect(remove.status).toBe(400);

    const grown = StudyResponse.parse(
      (
        await patch(study.id, {
          schedule: [
            session({ title: 'First week', minGapHours: 24 }),
            session({ title: 'Week 2', taskSetId: otherSet }),
          ],
        })
      ).body,
    ).study;
    expect(grown.schedule.map((s) => [s.title, s.minGapHours, s.tasks.length])).toEqual([
      ['First week', 24, 2],
      ['Week 2', null, 1],
    ]);
  });

  it('closes, reopens, and never goes back to draft', async () => {
    const study = await create();
    await patch(study.id, { status: 'active' });
    const closed = StudyResponse.parse((await patch(study.id, { status: 'closed' })).body).study;
    expect(closed.closedAt).not.toBeNull();
    const reopened = StudyResponse.parse((await patch(study.id, { status: 'active' })).body).study;
    expect(reopened.closedAt).toBeNull();
    const draft = await patch(study.id, { status: 'draft' });
    expect([draft.status, code(draft.body)]).toEqual([409, 'cannot_reopen_draft']);
    const actions = (await auditEntries(app.database.collections, { studyId: study.id })).map(
      (e) => e.action,
    );
    expect(actions).toEqual(['study.reopen', 'study.close', 'study.open', 'study.create']);
  });

  it('moves an open study to newer task versions only when asked', async () => {
    const set = await app.taskSet(cookie, ['py-strings']);
    const study = await create(newStudy([session({ taskSetId: set })]));
    await patch(study.id, { status: 'active' });
    const before = StudyResponse.parse(
      (await app.request('GET', `/api/studies/${study.id}`, { cookie })).body,
    ).study.schedule[0]?.tasks[0]?.version;

    const detail = (await app.request('GET', '/api/tasks/py-strings', { cookie })).body as {
      task: TaskInput;
    };
    await app.request('PUT', '/api/tasks/py-strings', {
      cookie,
      body: { ...detail.task, title: `${detail.task.title} (edited)` },
    });
    const still = StudyResponse.parse(
      (await app.request('GET', `/api/studies/${study.id}`, { cookie })).body,
    ).study;
    expect(still.schedule[0]?.tasks[0]?.version).toBe(before);

    const res = await app.request('POST', `/api/studies/${study.id}/task-versions`, { cookie });
    const { study: moved, changed } = TaskVersionsResponse.parse(res.body);
    expect(changed).toEqual([
      { session: 1, taskId: 'py-strings', from: before, to: moved.schedule[0]?.tasks[0]?.version },
    ]);
    expect(changed[0]?.to).not.toBe(before);
  });

  it('makes a new join code on request', async () => {
    const study = await create();
    const res = await app.request('POST', `/api/studies/${study.id}/join-code`, { cookie });
    expect(StudyResponse.parse(res.body).study.joinCode).not.toBe(study.joinCode);
  });

  it('names a study in links by a slug from its title, numbered when taken', async () => {
    const first = await create({ ...newStudy(), title: 'Emotions pilot' });
    const second = await create({ ...newStudy(), title: 'Emotions: pilot!' });
    expect([first.slug, second.slug]).toEqual(['emotions-pilot', 'emotions-pilot-2']);
    for (const ref of [second.slug, second.id]) {
      const res = await app.request('GET', `/api/studies/${ref}`, { cookie });
      expect(StudyResponse.parse(res.body).study.id).toBe(second.id);
    }
    // Changes name the study by id only.
    expect((await patch(second.slug, { description: 'Changed' })).status).toBe(404);
  });

  it('lets the slug follow the title while a draft, and fixes it once the study opens', async () => {
    const study = await create({ ...newStudy(), title: 'Placeholder' });
    expect(study.slug).toBe('placeholder');
    const renamed = await patch(study.id, { title: 'Pair programming 2027' });
    expect(StudyResponse.parse(renamed.body).study.slug).toBe('pair-programming-2027');
    expect((await patch(study.id, { status: 'active' })).status).toBe(200);
    const later = StudyResponse.parse(
      (await patch(study.id, { title: 'Pair programming, spring' })).body,
    ).study;
    expect([later.title, later.slug]).toEqual([
      'Pair programming, spring',
      'pair-programming-2027',
    ]);
    // The slug it had before is free again.
    expect((await create({ ...newStudy(), title: 'Placeholder' })).slug).toBe('placeholder');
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
      body: newStudy(),
    });
    expect([res.status, code(res.body)]).toEqual([403, 'forbidden']);
  });
});

describe('conditions', () => {
  const scripted = { ...DEFAULT_SUPPORT, type: 'scripted' as const };

  it('can be added, changed and removed while the study is a draft', async () => {
    const study = await create();
    const path = `/api/studies/${study.id}/conditions`;
    const added = await app.request('POST', path, {
      cookie,
      body: { name: 'Hints', support: scripted },
    });
    expect(added.status).toBe(201);
    const hints = ConditionResponse.parse(added.body).condition;
    expect(hints.support).toEqual(scripted);

    const taken = await app.request('POST', path, {
      cookie,
      body: { name: 'hints', support: scripted },
    });
    expect([taken.status, code(taken.body)]).toEqual([409, 'name_taken']);
    const llm = await app.request('POST', path, {
      cookie,
      body: { name: 'Generated', support: { ...scripted, type: 'llm' } },
    });
    expect(llm.status).toBe(201);
    const estimate = { kind: 'estimated_state', minProbability: 0.7, inARow: 2 };
    const pairs = await app.request('POST', path, {
      cookie,
      body: { name: 'Pairs', support: { ...scripted, rules: [estimate] }, groupSize: 2 },
    });
    expect([pairs.status, code(pairs.body)]).toEqual([400, 'rule_needs_solo']);
    await app.request(
      'DELETE',
      `/api/conditions/${ConditionResponse.parse(llm.body).condition.id}`,
      {
        cookie,
      },
    );

    const changed = await app.request('PATCH', `/api/conditions/${hints.id}`, {
      cookie,
      body: { support: { ...scripted, cooldownSec: 60 } },
    });
    expect(ConditionResponse.parse(changed.body).condition.support.cooldownSec).toBe(60);

    expect((await app.request('DELETE', `/api/conditions/${hints.id}`, { cookie })).status).toBe(
      204,
    );
    const { conditions } = ConditionListResponse.parse(
      (await app.request('GET', path, { cookie })).body,
    );
    expect(conditions.map((c) => c.name)).toEqual(['No support']);
    const last = await app.request('DELETE', `/api/conditions/${conditions[0]?.id ?? ''}`, {
      cookie,
    });
    expect([last.status, code(last.body)]).toEqual([409, 'last_condition']);
  });

  it('can only be renamed once the study has opened', async () => {
    const study = await create();
    const path = `/api/studies/${study.id}/conditions`;
    await app.request('POST', path, { cookie, body: { name: 'Hints', support: scripted } });
    await patch(study.id, { status: 'active' });
    const { conditions } = ConditionListResponse.parse(
      (await app.request('GET', path, { cookie })).body,
    );
    const hints = conditions[1];
    if (!hints) throw new Error('No second condition');

    const add = await app.request('POST', path, {
      cookie,
      body: { name: 'More', support: scripted },
    });
    expect([add.status, code(add.body)]).toEqual([409, 'conditions_locked']);
    const change = await app.request('PATCH', `/api/conditions/${hints.id}`, {
      cookie,
      body: { support: { ...scripted, maxPerTask: 1 } },
    });
    expect([change.status, code(change.body)]).toEqual([409, 'conditions_locked']);
    const remove = await app.request('DELETE', `/api/conditions/${hints.id}`, { cookie });
    expect([remove.status, code(remove.body)]).toEqual([409, 'conditions_locked']);
    const rename = await app.request('PATCH', `/api/conditions/${hints.id}`, {
      cookie,
      body: { name: 'Scripted hints', support: hints.support },
    });
    expect(ConditionResponse.parse(rename.body).condition.name).toBe('Scripted hints');
  });

  it('must fit the block size before the study opens', async () => {
    const study = await create();
    const path = `/api/studies/${study.id}/conditions`;
    await app.request('POST', path, { cookie, body: { name: 'B', support: scripted } });
    await app.request('POST', path, { cookie, body: { name: 'C', support: scripted } });
    await patch(study.id, { assignment: { method: 'block', blockSize: 4 } });
    const res = await patch(study.id, { status: 'active' });
    expect([res.status, code(res.body)]).toEqual([409, 'not_ready']);
    expect(ApiError.parse(res.body).error.message).toContain('block size');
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

describe('generated hints, estimation and signals', () => {
  const llm = { ...DEFAULT_LLM_SETTINGS, provider: 'fake' as const };

  it('keeps signals and lab models out of course studies', async () => {
    const face = { mouse: false, face: true, faceBlendshapes: false };
    const res = await app.request('POST', '/api/studies', {
      cookie,
      body: { ...newStudy(), signals: face },
    });
    expect([res.status, code(res.body)]).toEqual([400, 'signals_need_lab']);
    const lab = await app.request('POST', '/api/studies', {
      cookie,
      body: { ...newStudy(), estimation: { model: 'lab-v1' } },
    });
    expect([lab.status, code(lab.body)]).toEqual([400, 'model_not_allowed']);

    const study = await create({ ...newStudy(), mode: 'lab', signals: face });
    expect(study.signals).toEqual(face);
    const scores = await patch(study.id, {
      signals: { mouse: true, face: false, faceBlendshapes: true },
    });
    expect([scores.status, code(scores.body)]).toEqual([400, 'blendshapes_need_face']);
    expect((await patch(study.id, { estimation: { model: 'lab-v1' } })).status).toBe(200);
    const toCourse = await patch(study.id, { mode: 'course' });
    expect([toCourse.status, code(toCourse.body)]).toEqual([400, 'model_not_allowed']);
    const course = await patch(study.id, { mode: 'course', estimation: { model: 'course-v1' } });
    // A draft moved to course mode loses its signals.
    expect(StudyResponse.parse(course.body).study).toMatchObject({
      mode: 'course',
      signals: { mouse: false, face: false, faceBlendshapes: false },
      estimation: { model: 'course-v1' },
    });
  });

  it('opens only with a model for generated hints and estimation for the estimate rule', async () => {
    const study = await create();
    const path = `/api/studies/${study.id}/conditions`;
    const rule = { kind: 'estimated_state', minProbability: 0.7, inARow: 2 };
    await app.request('POST', path, {
      cookie,
      body: { name: 'Generated', support: { ...DEFAULT_SUPPORT, type: 'llm', rules: [rule] } },
    });
    const res = await patch(study.id, { status: 'active' });
    expect([res.status, code(res.body)]).toEqual([409, 'not_ready']);
    const message = ApiError.parse(res.body).error.message;
    expect(message).toContain('no language model is set');
    expect(message).toContain('state estimation is off');

    await patch(study.id, { llm, estimation: { model: 'course-v1' } });
    expect((await patch(study.id, { status: 'active' })).status).toBe(200);
  });

  it('fixes the settings once the study opens, but lets generated hints pause', async () => {
    const study = await create({ ...newStudy(), llm });
    await patch(study.id, { status: 'active' });
    const paused = await patch(study.id, { llm: { ...llm, paused: true } });
    expect(StudyResponse.parse(paused.body).study.llm?.paused).toBe(true);
    const model = await patch(study.id, { llm: { ...llm, model: 'other-model' } });
    expect([model.status, code(model.body)]).toEqual([409, 'llm_locked']);
    const off = await patch(study.id, { llm: null });
    expect([off.status, code(off.body)]).toEqual([409, 'llm_locked']);
    const estimation = await patch(study.id, { estimation: { model: 'course-v1' } });
    expect([estimation.status, code(estimation.body)]).toEqual([409, 'settings_locked']);
    const entries = await auditEntries(app.database.collections, { studyId: study.id });
    expect(entries.some((e) => JSON.stringify(e).includes('generated hints'))).toBe(true);
  });
});
