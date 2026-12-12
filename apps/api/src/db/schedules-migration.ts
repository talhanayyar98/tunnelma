/**
 * Migration 2026-12-002: Phase 1 documents to the Phase 2 model. Each step only touches documents
 * still in the Phase 1 shape, so running it again changes nothing.
 */
import { DEFAULT_ASSIGNMENT, DEFAULT_SUPPORT, newId } from '@tunnelma/shared';
import { MongoServerError } from 'mongodb';

import { taskSetSlug } from '../services/slugs';
import { latestVersions } from '../services/tasks';
import type { Collections, StudyDoc, TaskVersionDoc } from './index';

type Phase1Study = Omit<StudyDoc, 'schedule'> & { taskIds: string[] };

/** A study's task list becomes a task set, and the study a one-session schedule. */
async function studies(c: Collections, now: Date): Promise<void> {
  const old = await c.studies.find<Phase1Study>({ taskIds: { $exists: true } }).toArray();
  for (const study of old) {
    let taskSetId: string | null = null;
    if (study.taskIds.length > 0) {
      const title = `${study.title}: tasks`.slice(0, 200);
      // A set made by an earlier, interrupted run of this migration is used again.
      const existing = await c.taskSets.findOne({ title, createdBy: null, taskIds: study.taskIds });
      taskSetId = existing?._id ?? newId();
      if (!existing) {
        await c.taskSets.insertOne({
          _id: taskSetId,
          slug: await taskSetSlug(c, title),
          title,
          description: 'Made from the study’s task list when studies got schedules.',
          taskIds: study.taskIds,
          createdBy: null,
          createdAt: now,
          updatedAt: now,
          archivedAt: null,
        });
      }
    }
    // An opened study fixes its task versions; Phase 1 gave every session the newest ones.
    const opened = study.status !== 'draft';
    const latest = opened
      ? await latestVersions(c, study.taskIds)
      : new Map<string, TaskVersionDoc>();
    const tasks = opened
      ? study.taskIds.flatMap((id) => {
          const version = latest.get(id)?.version;
          return version ? [{ id, version }] : [];
        })
      : [];
    const first = await c.sessions
      .find({ studyId: study._id })
      .sort({ startedAt: 1 })
      .limit(1)
      .next();
    await c.studies.updateOne(
      { _id: study._id },
      {
        $set: {
          schedule: [{ title: 'Session 1', taskSetId, opensAt: null, minGapHours: null, tasks }],
          assignment: { ...DEFAULT_ASSIGNMENT },
          openedAt: opened ? (first?.startedAt ?? study.updatedAt) : null,
          closedAt: study.status === 'closed' ? study.updatedAt : null,
          dataDeletedAt: null,
        },
        $unset: { taskIds: '' },
      },
    );
  }
}

/** True for "no such index" and "no such collection", which a fresh database gives. */
function missing(error: unknown): boolean {
  return (
    error instanceof MongoServerError &&
    (error.codeName === 'IndexNotFound' || error.codeName === 'NamespaceNotFound')
  );
}

export async function migrateToSchedules(c: Collections, now: Date): Promise<void> {
  await studies(c, now);

  // Conditions: support grows from { type } to the full settings, with the defaults.
  await c.conditions.updateMany({ 'support.rules': { $exists: false } }, [
    { $set: { support: { $mergeObjects: [{ $literal: DEFAULT_SUPPORT }, '$support'] } } },
  ]);

  // Participants: one token becomes a list (one per browser). The old unique index would refuse
  // documents without the old field, so it goes first. Phase 1 participants joined when created.
  try {
    await c.participants.dropIndex('tokenHash_1');
  } catch (error) {
    if (!missing(error)) throw error;
  }
  await c.participants.updateMany({ tokenHash: { $exists: true } }, [
    {
      $set: {
        tokenHashes: ['$tokenHash'],
        personalCodeHash: null,
        assignment: null,
        joinedAt: '$createdAt',
        dataDeletedAt: null,
      },
    },
    { $unset: 'tokenHash' },
  ]);

  // Sessions: Phase 1 numbered each participant's sessions, and all of them were the study's one
  // session; the old number becomes the attempt.
  await c.sessions.updateMany({ attempt: { $exists: false } }, [
    { $set: { attempt: '$index', index: 1, rejectedEvents: 0 } },
  ]);
}
