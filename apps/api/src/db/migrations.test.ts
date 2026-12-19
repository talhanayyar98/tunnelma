import { randomUUID } from 'node:crypto';

import { DEFAULT_COLLABORATION, DEFAULT_GROUPING, DEFAULT_SUPPORT, newId } from '@tunnelma/shared';
import { loadTasks } from '@tunnelma/tasks';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { Database } from './index';
import { createDatabase } from './index';
import { migrate, prepareDatabase } from './migrations';

const MONGODB_URI = process.env.MONGODB_TEST_URI ?? 'mongodb://127.0.0.1:27018';
const BUNDLED = loadTasks();
const now = new Date('2026-12-11T10:00:00.000Z');
const earlier = new Date('2026-11-01T10:00:00.000Z');
let database: Database;

const ids = {
  draft: newId(),
  open: newId(),
  copy: newId(),
  condition: newId(),
  participant: newId(),
};

/** Documents as Phase 1 stored them, with Phase 1's unique token index. */
beforeAll(async () => {
  database = createDatabase(MONGODB_URI, `tunnelma_test_${randomUUID().slice(0, 8)}`);
  const { db } = database;
  const study = (id: string, status: string, taskIds: string[], joinCode: string) => ({
    _id: id,
    title: `Study ${status}`,
    status,
    joinCode,
    taskIds,
    createdAt: earlier,
    updatedAt: earlier,
  });
  await db.collection('studies').insertMany([
    study(ids.draft, 'draft', [], 'DRAFT2'),
    study(ids.open, 'active', ['py-loops', 'py-strings'], 'OPEN22'),
    // Same title as the first draft, made later.
    { ...study(ids.copy, 'draft', [], 'COPY22'), createdAt: new Date(earlier.getTime() + 1) },
  ] as never[]);
  await db
    .collection('conditions')
    .insertOne({ _id: ids.condition, studyId: ids.open, support: { type: 'none' } } as never);
  await db.collection('participants').createIndex({ tokenHash: 1 }, { unique: true }, undefined);
  await db.collection('participants').insertOne({
    _id: ids.participant,
    studyId: ids.open,
    code: 'P001',
    conditionId: ids.condition,
    tokenHash: 'a'.repeat(64),
    createdAt: earlier,
  } as never);
  await db.collection('sessions').insertMany(
    [1, 2].map((index) => ({
      _id: newId(),
      studyId: ids.open,
      participantId: ids.participant,
      index,
      startedAt: new Date(earlier.getTime() + index * 60_000),
    })) as never[],
  );
  // An account as Phase 1 to 4 stored it.
  await db.collection('researchers').insertOne({
    _id: newId(),
    email: 'early@example.org',
    name: 'Early',
    role: 'admin',
    passwordHash: 'scrypt$x',
    createdAt: earlier,
    disabledAt: null,
  } as never);
  await prepareDatabase(database.collections, BUNDLED, now);
});
afterAll(async () => {
  await database.db.dropDatabase();
  await database.close();
});

describe('migration 2026-12-002', () => {
  it('turns a study’s task list into a task set and a one-session schedule', async () => {
    const c = database.collections;
    const open = await c.studies.findOne({ _id: ids.open });
    const set = await c.taskSets.findOne({ _id: open?.schedule[0]?.taskSetId ?? '' });
    expect(set).toMatchObject({
      title: 'Study active: tasks',
      taskIds: ['py-loops', 'py-strings'],
    });
    const loops = await c.tasks.findOne({ _id: 'py-loops' });
    expect(open).toMatchObject({
      schedule: [{ title: 'Session 1', opensAt: null, minGapHours: null }],
      assignment: { method: 'block', blockSize: null },
      openedAt: new Date(earlier.getTime() + 60_000),
      closedAt: null,
      dataDeletedAt: null,
    });
    // An open study fixes the versions its sessions get.
    expect(open?.schedule[0]?.tasks[0]).toEqual({ id: 'py-loops', version: loops?.latestVersion });
    expect(open).not.toHaveProperty('taskIds');

    const draft = await c.studies.findOne({ _id: ids.draft });
    expect(draft).toMatchObject({
      schedule: [{ taskSetId: null, tasks: [] }],
      openedAt: null,
    });
  });

  it('gives conditions the full support settings, keeping their type', async () => {
    const condition = await database.collections.conditions.findOne({ _id: ids.condition });
    expect(condition?.support).toEqual({ ...DEFAULT_SUPPORT, type: 'none' });
  });

  it('keeps participants’ tokens as a list, and numbers sessions as attempts', async () => {
    const c = database.collections;
    const participant = await c.participants.findOne({ _id: ids.participant });
    expect(participant).toMatchObject({
      tokenHashes: ['a'.repeat(64)],
      personalCodeHash: null,
      joinedAt: earlier,
      dataDeletedAt: null,
    });
    expect(participant).not.toHaveProperty('tokenHash');
    const sessions = await c.sessions.find().sort({ startedAt: 1 }).toArray();
    expect(sessions.map((s) => [s.index, s.attempt, s.rejectedEvents])).toEqual([
      [1, 1, 0],
      [1, 2, 0],
    ]);
    const indexes = await c.participants.indexes();
    expect(indexes.map((i) => i.name)).not.toContain('tokenHash_1');
  });

  it('runs only once', async () => {
    expect(await migrate({ c: database.collections, bundledTasks: BUNDLED, now })).toEqual([]);
    expect(await database.collections.taskSets.countDocuments()).toBe(1);
  });
});

describe('migration 2026-12-003', () => {
  it('gives studies and task sets slugs from their titles, numbering repeats oldest first', async () => {
    const c = database.collections;
    const slugs = await Promise.all(
      [ids.draft, ids.copy, ids.open].map(
        async (id) => (await c.studies.findOne({ _id: id }))?.slug,
      ),
    );
    expect(slugs).toEqual(['study-draft', 'study-draft-2', 'study-active']);
    expect((await c.taskSets.findOne())?.slug).toBe('study-active-tasks');
    expect((await c.studies.indexes()).map((i) => i.name)).toContain('slug_1');
  });
});

describe('migration 2026-12-004', () => {
  it('gives existing studies, conditions, participants and sessions the solo defaults', async () => {
    const c = database.collections;
    expect((await c.studies.findOne({ _id: ids.open }))?.grouping).toEqual(DEFAULT_GROUPING);
    expect(await c.conditions.findOne({ _id: ids.condition })).toMatchObject({
      collaboration: DEFAULT_COLLABORATION,
    });
    expect((await c.participants.findOne({ _id: ids.participant }))?.team).toBeNull();
    const sessions = await c.sessions.find().toArray();
    expect(sessions.map((s) => s.groupState)).toEqual([null, null]);
  });
});

describe('migration 2026-12-005', () => {
  it('turns generated hints, estimation and facial-expression scores off', async () => {
    const c = database.collections;
    for (const id of [ids.draft, ids.open]) {
      expect(await c.studies.findOne({ _id: id })).toMatchObject({
        llm: null,
        estimation: null,
        signals: { mouse: false, face: false, faceBlendshapes: false },
      });
    }
  });
});

describe('migration 2026-12-006', () => {
  it('keeps the passwords existing accounts chose', async () => {
    const account = await database.collections.researchers.findOne({ email: 'early@example.org' });
    expect(account?.mustChangePassword).toBe(false);
  });
});

describe('migration 2026-12-007', () => {
  it('shows existing studies to participants in English', async () => {
    const c = database.collections;
    for (const id of [ids.draft, ids.open, ids.copy]) {
      expect((await c.studies.findOne({ _id: id }))?.language).toBe('en');
    }
  });
});
