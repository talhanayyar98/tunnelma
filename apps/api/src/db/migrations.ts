/**
 * Data migrations: changes to stored documents when the data model changes. Each runs once, in
 * order, and is recorded in `migrations`. Each is also safe to run again, in case the API stopped
 * half-way through one.
 */
import { DEFAULT_COLLABORATION, DEFAULT_GROUPING } from '@tunnelma/shared';
import type { TaskSource } from '@tunnelma/tasks';

import { addMissingSlugs } from '../services/slugs';
import { importBundledTasks } from '../services/tasks';
import type { Collections } from './index';
import { ensureIndexes } from './index';
import { migrateToSchedules } from './schedules-migration';

export interface MigrationContext {
  c: Collections;
  bundledTasks: readonly TaskSource[];
  now: Date;
}

export interface Migration {
  id: string;
  run(ctx: MigrationContext): Promise<void>;
}

export const MIGRATIONS: Migration[] = [
  {
    id: '2026-12-001-bundled-tasks',
    async run({ c, bundledTasks, now }: MigrationContext): Promise<void> {
      await importBundledTasks(c, bundledTasks, now);
    },
  },
  {
    id: '2026-12-002-schedules-and-codes',
    async run({ c, now }: MigrationContext): Promise<void> {
      await migrateToSchedules(c, now);
    },
  },
  {
    id: '2026-12-003-slugs',
    async run({ c }: MigrationContext): Promise<void> {
      await addMissingSlugs(c);
    },
  },
  {
    // Phase 3: group work. Everything stored so far is solo work.
    id: '2026-12-004-groups',
    async run({ c }: MigrationContext): Promise<void> {
      const missing = (field: string) => ({ [field]: { $exists: false } });
      await Promise.all([
        c.studies.updateMany(missing('grouping'), { $set: { grouping: DEFAULT_GROUPING } }),
        c.conditions.updateMany(missing('collaboration'), {
          $set: { collaboration: DEFAULT_COLLABORATION },
        }),
        c.participants.updateMany(missing('team'), { $set: { team: null } }),
        c.sessions.updateMany(missing('groupState'), { $set: { groupState: null } }),
      ]);
    },
  },
  {
    // Phase 4: generated hints and state estimation, both off; no facial-expression scores.
    id: '2026-12-005-llm-and-estimation',
    async run({ c }: MigrationContext): Promise<void> {
      const missing = (field: string) => ({ [field]: { $exists: false } });
      await c.studies.updateMany(missing('signals'), {
        $set: { signals: { mouse: false, face: false, faceBlendshapes: false } },
      });
      await Promise.all([
        c.studies.updateMany(missing('llm'), { $set: { llm: null } }),
        c.studies.updateMany(missing('estimation'), { $set: { estimation: null } }),
        c.studies.updateMany(missing('signals.faceBlendshapes'), {
          $set: { 'signals.faceBlendshapes': false },
        }),
      ]);
    },
  },
  {
    // Phase 5: accounts managed by admins (ADR 0020). Existing passwords were chosen already.
    id: '2026-12-006-accounts',
    async run({ c }: MigrationContext): Promise<void> {
      await c.researchers.updateMany(
        { mustChangePassword: { $exists: false } },
        { $set: { mustChangePassword: false } },
      );
    },
  },
  {
    // Phase 5: the language participants see (ADR 0021). Every study so far was in English.
    id: '2026-12-007-study-language',
    async run({ c }: MigrationContext): Promise<void> {
      await c.studies.updateMany({ language: { $exists: false } }, { $set: { language: 'en' } });
    },
  },
];

/** Runs the migrations that have not run yet; returns their ids. */
export async function migrate(
  ctx: MigrationContext,
  migrations: readonly Migration[] = MIGRATIONS,
): Promise<string[]> {
  const done = new Set((await ctx.c.migrations.find().toArray()).map((m) => m._id));
  const ran: string[] = [];
  for (const migration of migrations) {
    if (done.has(migration.id)) continue;
    await migration.run(ctx);
    await ctx.c.migrations.updateOne(
      { _id: migration.id },
      { $setOnInsert: { appliedAt: new Date() } },
      { upsert: true },
    );
    ran.push(migration.id);
  }
  return ran;
}

/** Brings a database up to date: migrations first, then the indexes that rely on them. */
export async function prepareDatabase(
  c: Collections,
  bundledTasks: readonly TaskSource[],
  now = new Date(),
): Promise<string[]> {
  const ran = await migrate({ c, bundledTasks, now });
  await ensureIndexes(c);
  return ran;
}
