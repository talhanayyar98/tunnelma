import { randomUUID } from 'node:crypto';

import type { TaskInput } from '@tunnelma/shared';
import { newId } from '@tunnelma/shared';
import { loadTasks, versionOf } from '@tunnelma/tasks';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { Database } from '../db';
import { createDatabase } from '../db';
import { migrate, prepareDatabase } from '../db/migrations';
import {
  deleteTask,
  latestVersions,
  markTested,
  saveTask,
  setTaskStatus,
  taskDetail,
  versionKey,
  versionStudies,
} from './tasks';

const MONGODB_URI = process.env.MONGODB_TEST_URI ?? 'mongodb://127.0.0.1:27018';
const BUNDLED = loadTasks();
const now = new Date('2026-12-11T10:00:00.000Z');
let database: Database;

beforeAll(async () => {
  database = createDatabase(MONGODB_URI, `tunnelma_test_${randomUUID().slice(0, 8)}`);
  await prepareDatabase(database.collections, BUNDLED, now);
});
afterAll(async () => {
  await database.db.dropDatabase();
  await database.close();
});

const input = (overrides: Partial<TaskInput> = {}): TaskInput => ({
  id: 'py-new',
  title: 'New task',
  language: 'python',
  difficulty: 'easy',
  tags: ['loops'],
  prompt: 'Print 1.',
  starterCode: '',
  tests: 'def test_one():\n    assert True\n',
  exampleTests: '',
  hints: ['Use print.'],
  solution: 'print(1)\n',
  ...overrides,
});
const save = (task: TaskInput, mode: 'create' | 'update' | 'upsert' = 'update') =>
  saveTask(database.collections, task, { by: null, now, mode, source: 'dashboard' });

describe('bundled tasks', () => {
  it('are imported once, at revision 1', async () => {
    const c = database.collections;
    expect(await c.tasks.countDocuments()).toBe(BUNDLED.length);
    const loops = await taskDetail(c, 'py-loops');
    expect(loops).toMatchObject({ revision: 1, source: 'bundled', status: 'active' });
    expect(loops.hints.length).toBeGreaterThan(0);
    expect(loops.solution).toContain('def sum_to');
    expect(await migrate({ c, bundledTasks: BUNDLED, now })).toEqual([]);
  });

  it('keep the Phase 1 version that sessions used, as revision 1', async () => {
    const other = createDatabase(MONGODB_URI, `tunnelma_test_${randomUUID().slice(0, 8)}`);
    try {
      const loops = BUNDLED.find((t) => t.id === 'py-loops');
      if (!loops) throw new Error('No py-loops');
      const legacy = versionOf({ ...loops, hints: [], exampleTests: '' });
      await other.collections.sessions.insertOne({
        _id: newId(),
        tasks: [{ id: 'py-loops', version: legacy }],
      } as never);
      await prepareDatabase(other.collections, BUNDLED, now);
      const versions = await other.collections.taskVersions
        .find({ taskId: 'py-loops' })
        .sort({ revision: 1 })
        .toArray();
      expect(versions.map((v) => [v.revision, v.version, v.hints.length > 0])).toEqual([
        [1, legacy, false],
        [2, loops.version, true],
      ]);
    } finally {
      await other.db.dropDatabase();
      await other.close();
    }
  });
});

describe('saveTask', () => {
  it('creates a task and refuses the same id twice', async () => {
    const first = await save(input(), 'create');
    expect(first).toMatchObject({ newTask: true, newVersion: true });
    expect(first.version.revision).toBe(1);
    await expect(save(input(), 'create')).rejects.toMatchObject({ code: 'task_exists' });
  });

  it('makes a new revision only when the content changes', async () => {
    const same = await save(input({ solution: 'print(1)  # same output\n' }));
    expect(same.newVersion).toBe(false);
    const changed = await save(input({ prompt: 'Print the number 1.' }));
    expect(changed).toMatchObject({ newVersion: true, newTask: false });
    expect(changed.version.revision).toBe(2);
    expect(changed.head.latestVersion).toBe(changed.version.version);
  });

  it('points back at an old version when content returns to it', async () => {
    const back = await save(input());
    expect(back.newVersion).toBe(false);
    expect(back.version.revision).toBe(1);
    expect(back.head.revisions).toBe(2);
  });

  it('keeps the tested mark when only the description changes', async () => {
    const c = database.collections;
    const detail = await taskDetail(c, 'py-new');
    await markTested(c, 'py-new', detail.version, now);
    const described = await save(input({ prompt: 'Print one, the number.' }));
    expect(described.newVersion).toBe(true);
    expect((await taskDetail(c, 'py-new')).testedVersion).toBe(described.version.version);
    // The tests changed: the mark stays on the version that was tested.
    await save(input({ prompt: 'Print one, the number.', tests: `${detail.tests}\n` }));
    expect((await taskDetail(c, 'py-new')).testedVersion).toBe(described.version.version);
    await save(input());
  });

  it('clears the tested mark when the solution changes', async () => {
    const c = database.collections;
    const detail = await taskDetail(c, 'py-new');
    await markTested(c, 'py-new', detail.version, now);
    expect((await taskDetail(c, 'py-new')).testedVersion).toBe(detail.version);
    await save(input({ solution: 'print(2 - 1)\n' }));
    expect((await taskDetail(c, 'py-new')).testedVersion).toBeNull();
    await expect(markTested(c, 'py-new', '000000000000', now)).rejects.toMatchObject({
      code: 'version_changed',
    });
  });

  it('checks the test functions', async () => {
    await expect(save(input({ tests: 'x = 1\n' }))).rejects.toMatchObject({ code: 'no_tests' });
    await expect(
      save(input({ exampleTests: 'def test_one():\n    pass\n' })),
    ).rejects.toMatchObject({ code: 'duplicate_test' });
  });

  it('needs an existing task to update', async () => {
    await expect(save(input({ id: 'py-missing' }))).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('latestVersions', () => {
  it('gives the current version of each existing task', async () => {
    const latest = await latestVersions(database.collections, ['py-loops', 'py-unknown']);
    expect([...latest.keys()]).toEqual(['py-loops']);
    expect(latest.get('py-loops')?._id).toBe(
      versionKey('py-loops', latest.get('py-loops')?.version ?? ''),
    );
  });
});

describe('deleteTask', () => {
  it('deletes an unused task with its versions', async () => {
    const c = database.collections;
    await save(input({ id: 'py-unused' }), 'create');
    await deleteTask(c, 'py-unused');
    expect(await c.tasks.findOne({ _id: 'py-unused' })).toBeNull();
    expect(await c.taskVersions.countDocuments({ taskId: 'py-unused' })).toBe(0);
  });

  it('refuses a task a session used; it can be archived instead', async () => {
    const c = database.collections;
    await c.sessions.insertOne({ _id: newId(), tasks: [{ id: 'py-new', version: 'x' }] } as never);
    await expect(deleteTask(c, 'py-new')).rejects.toMatchObject({ code: 'task_in_use' });
    expect((await setTaskStatus(c, 'py-new', 'archived', now)).status).toBe('archived');
  });
});

describe('versionStudies', () => {
  it('names the studies whose sessions or schedule use each version', async () => {
    const c = database.collections;
    const [first, second] = [newId(), newId()];
    await c.studies.insertMany([
      { _id: first, slug: 'b-study', title: 'B study', joinCode: 'VSTUDA' },
      {
        _id: second,
        slug: 'a-study',
        title: 'A study',
        joinCode: 'VSTUDB',
        schedule: [{ tasks: [{ id: 'py-versions', version: 'bbbbbbbbbbbb' }] }],
      },
    ] as never);
    await c.sessions.insertMany([
      { _id: newId(), studyId: first, tasks: [{ id: 'py-versions', version: 'aaaaaaaaaaaa' }] },
      { _id: newId(), studyId: first, tasks: [{ id: 'py-versions', version: 'aaaaaaaaaaaa' }] },
      { _id: newId(), studyId: second, tasks: [{ id: 'py-versions', version: 'aaaaaaaaaaaa' }] },
      { _id: newId(), studyId: second, tasks: [{ id: 'other', version: 'bbbbbbbbbbbb' }] },
    ] as never);
    const studies = await versionStudies(c, 'py-versions');
    expect(Object.fromEntries(studies)).toEqual({
      aaaaaaaaaaaa: [
        { id: second, slug: 'a-study', title: 'A study' },
        { id: first, slug: 'b-study', title: 'B study' },
      ],
      bbbbbbbbbbbb: [{ id: second, slug: 'a-study', title: 'A study' }],
    });
  });
});
