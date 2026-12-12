import type { TaskInput } from '@tunnelma/shared';
import {
  ApiError,
  TaskDetailResponse,
  TaskImportResponse,
  TaskListResponse,
  TaskSetListResponse,
  TaskSetResponse,
} from '@tunnelma/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { auditEntries } from '../services/audit';
import type { TestApp } from '../test/app';
import { startTestApp } from '../test/app';

let app: TestApp;
let cookie: string;
let viewer: string;
beforeAll(async () => {
  app = await startTestApp();
  ({ cookie } = await app.login('researcher'));
  ({ cookie: viewer } = await app.login('viewer'));
});
afterAll(() => app.close());

const code = (body: unknown) => ApiError.parse(body).error.code;

const task = (overrides: Partial<TaskInput> = {}): TaskInput => ({
  id: 'py-double',
  title: 'Double it',
  language: 'python',
  difficulty: 'easy',
  tags: ['functions'],
  prompt: 'Write `double(n)`.',
  starterCode: 'def double(n):\n    pass\n',
  exampleTests: 'def test_example():\n    assert double(1) == 2\n',
  tests: 'def test_hidden():\n    assert double(21) == 42\n',
  hints: ['Multiply by 2.', 'Return the result.'],
  solution: 'def double(n):\n    return n * 2\n',
  ...overrides,
});

describe('tasks', () => {
  it('lists the bundled tasks, also to viewers', async () => {
    const res = await app.request('GET', '/api/tasks', { cookie: viewer });
    expect(res.status).toBe(200);
    const { tasks } = TaskListResponse.parse(res.body);
    expect(tasks.map((t) => t.id)).toContain('py-loops');
    expect(tasks.find((t) => t.id === 'py-loops')).toMatchObject({
      revision: 1,
      source: 'bundled',
    });
  });

  it('lets researchers, not viewers, create a task', async () => {
    expect((await app.request('POST', '/api/tasks', { cookie: viewer, body: task() })).status).toBe(
      403,
    );
    const res = await app.request('POST', '/api/tasks', { cookie, body: task() });
    expect(res.status).toBe(201);
    const body = TaskDetailResponse.parse(res.body);
    expect(body.task).toMatchObject({ id: 'py-double', revision: 1, testedVersion: null });
    expect(body.versions).toHaveLength(1);
    expect(body.versions[0]).toMatchObject({ createdBy: 'Test researcher', studies: [] });
    const again = await app.request('POST', '/api/tasks', { cookie, body: task() });
    expect(code(again.body)).toBe('task_exists');
  });

  it('saves a new revision when the content changes', async () => {
    const res = await app.request('PUT', '/api/tasks/py-double', {
      cookie,
      body: task({ hints: ['Multiply by 2.'] }),
    });
    const body = TaskDetailResponse.parse(res.body);
    expect(body.task.revision).toBe(2);
    expect(body.versions.map((v) => v.revision)).toEqual([2, 1]);
    const old = await app.request(
      'GET',
      `/api/tasks/py-double/versions/${body.versions[1]?.version ?? ''}`,
      { cookie: viewer },
    );
    expect(old.body).toMatchObject({
      version: { revision: 1, hints: ['Multiply by 2.', 'Return the result.'] },
    });
  });

  it('keeps the id', async () => {
    const res = await app.request('PUT', '/api/tasks/py-double', {
      cookie,
      body: task({ id: 'py-other' }),
    });
    expect(code(res.body)).toBe('id_mismatch');
  });

  it('records that the current version was tested', async () => {
    const current = TaskDetailResponse.parse(
      (await app.request('GET', '/api/tasks/py-double', { cookie })).body,
    );
    const res = await app.request('POST', '/api/tasks/py-double/tested', {
      cookie,
      body: { version: current.task.version },
    });
    expect(TaskDetailResponse.parse(res.body).task.testedVersion).toBe(current.task.version);
  });

  it('archives and restores, and hides archived tasks from the default list', async () => {
    await app.request('POST', '/api/tasks/py-double/archive', { cookie });
    const active = TaskListResponse.parse(
      (await app.request('GET', '/api/tasks', { cookie })).body,
    );
    expect(active.tasks.map((t) => t.id)).not.toContain('py-double');
    const all = TaskListResponse.parse(
      (await app.request('GET', '/api/tasks?status=all', { cookie })).body,
    );
    expect(all.tasks.find((t) => t.id === 'py-double')?.status).toBe('archived');
    const restored = await app.request('POST', '/api/tasks/py-double/restore', { cookie });
    expect(TaskDetailResponse.parse(restored.body).task.status).toBe('active');
  });

  it('exports YAML and imports it back unchanged', async () => {
    const res = await app.request('GET', '/api/tasks/py-double/yaml', { cookie: viewer });
    expect(res.headers.get('content-disposition')).toContain('py-double.task.yaml');
    const yaml = res.body as string;
    expect(yaml).toContain('format: tunnelma-task/1');
    expect(yaml).toContain('return n * 2');
    const back = await app.request('POST', '/api/tasks/import', { cookie, body: { yaml } });
    expect(TaskImportResponse.parse(back.body).tasks).toEqual([
      { id: 'py-double', title: 'Double it', outcome: 'unchanged', revision: 2 },
    ]);
  });

  it('previews an import in a dry run and explains invalid files', async () => {
    const yaml = (
      (await app.request('GET', '/api/tasks/py-double/yaml', { cookie })).body as string
    ).replace('id: py-double', 'id: py-triple');
    const dry = await app.request('POST', '/api/tasks/import', {
      cookie,
      body: { yaml, dryRun: true },
    });
    expect(TaskImportResponse.parse(dry.body).tasks[0]).toMatchObject({
      id: 'py-triple',
      outcome: 'new_task',
      revision: null,
    });
    expect((await app.request('GET', '/api/tasks/py-triple', { cookie })).status).toBe(404);
    const bad = await app.request('POST', '/api/tasks/import', {
      cookie,
      body: { yaml: 'format: tunnelma-task/1\nid: x\n' },
    });
    expect(bad.status).toBe(400);
    expect(code(bad.body)).toBe('invalid_file');
  });
});

describe('task sets', () => {
  let setId = '';

  it('creates, edits and exports a set', async () => {
    const res = await app.request('POST', '/api/task-sets', {
      cookie,
      body: { title: 'Week 1', taskIds: ['py-variables', 'py-double'] },
    });
    expect(res.status).toBe(201);
    const { taskSet } = TaskSetResponse.parse(res.body);
    setId = taskSet.id;
    expect(taskSet).toMatchObject({ description: '', studies: 0, archivedAt: null });
    // Its page's link names it by a slug from the title.
    expect(taskSet.slug).toBe('week-1');
    const bySlug = await app.request('GET', '/api/task-sets/week-1', { cookie });
    expect(TaskSetResponse.parse(bySlug.body).taskSet.id).toBe(setId);

    const edited = await app.request('PUT', `/api/task-sets/${setId}`, {
      cookie,
      body: { title: 'Week 1', description: 'Basics', taskIds: ['py-double', 'py-variables'] },
    });
    expect(TaskSetResponse.parse(edited.body).taskSet.taskIds).toEqual([
      'py-double',
      'py-variables',
    ]);

    const unknown = await app.request('PUT', `/api/task-sets/${setId}`, {
      cookie,
      body: { title: 'Week 1', taskIds: ['py-nope'] },
    });
    expect(code(unknown.body)).toBe('unknown_task');

    const yaml = await app.request('GET', `/api/task-sets/${setId}/yaml`, { cookie });
    expect(yaml.headers.get('content-disposition')).toContain('week-1.task-set.yaml');
    expect(yaml.body as string).toContain('format: tunnelma-task-set/1');
  });

  it('imports a set file as a new set', async () => {
    const yaml = (await app.request('GET', `/api/task-sets/${setId}/yaml`, { cookie }))
      .body as string;
    const res = await app.request('POST', '/api/tasks/import', { cookie, body: { yaml } });
    const body = TaskImportResponse.parse(res.body);
    expect(body.tasks.map((t) => t.outcome)).toEqual(['unchanged', 'unchanged']);
    expect(body.taskSet?.id).not.toBe(setId);
    expect(body.taskSet?.slug).toBe('week-1-2');
    const sets = TaskSetListResponse.parse(
      (await app.request('GET', '/api/task-sets', { cookie })).body,
    );
    expect(sets.taskSets).toHaveLength(2);
  });

  it('refuses to delete a task in a set', async () => {
    const res = await app.request('DELETE', '/api/tasks/py-double', { cookie });
    expect(code(res.body)).toBe('task_in_use');
  });

  it('archives a set', async () => {
    await app.request('POST', `/api/task-sets/${setId}/archive`, { cookie });
    const active = TaskSetListResponse.parse(
      (await app.request('GET', '/api/task-sets', { cookie })).body,
    );
    expect(active.taskSets.map((s) => s.id)).not.toContain(setId);
  });
});

describe('audit log', () => {
  it('records task changes with who made them', async () => {
    const entries = await auditEntries(app.database.collections, {});
    const actions = entries.map((e) => e.action);
    for (const action of [
      'task.create',
      'task.update',
      'task.tested',
      'task.archive',
      'task.restore',
      'task_set.create',
      'task_set.import',
    ]) {
      expect(actions).toContain(action);
    }
    expect(entries.find((e) => e.action === 'task.create')).toMatchObject({
      actor: { name: 'Test researcher' },
      target: { kind: 'task', id: 'py-double', label: 'Double it' },
    });
  });
});
