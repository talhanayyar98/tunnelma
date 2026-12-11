import type { SessionClient, StartSessionResponse } from '@tunnelma/shared';
import { newId } from '@tunnelma/shared';

import type { AppContext } from '../context';
import type { Collections, ParticipantDoc, SessionDoc } from '../db';
import { toSession } from '../db/mappers';
import { HttpError } from '../http';
import { latestVersions, toPublicTask, versionKey, versionsByKey } from './tasks';

/**
 * Starts a session, or continues the participant's active one (after a reload, for example).
 * An active session that has been silent longer than the timeout is ended first.
 */
export async function startSession(
  ctx: AppContext,
  participant: ParticipantDoc,
  client: SessionClient,
  timeoutMinutes: number,
): Promise<StartSessionResponse> {
  const study = await ctx.c.studies.findOne({ _id: participant.studyId });
  if (study?.status !== 'active') {
    throw new HttpError(409, 'study_closed', 'This study is not open at the moment.');
  }
  const now = ctx.now();
  await endInactiveSessions(ctx.c, now, timeoutMinutes, { participantId: participant._id });

  let session = await ctx.c.sessions.findOneAndUpdate(
    { participantId: participant._id, status: 'active' },
    { $set: { lastSeenAt: now } },
    { returnDocument: 'after' },
  );
  const resumed = session !== null;
  if (!session) {
    const latest = await latestVersions(ctx.c, study.taskIds);
    const previous = await ctx.c.sessions.countDocuments({ participantId: participant._id });
    session = {
      _id: newId(),
      studyId: study._id,
      participantId: participant._id,
      conditionId: participant.conditionId,
      groupId: null,
      index: previous + 1,
      status: 'active',
      startedAt: now,
      endedAt: null,
      endReason: null,
      lastSeenAt: now,
      tasks: study.taskIds.flatMap((id) => {
        const task = latest.get(id);
        return task ? [{ id, version: task.version }] : [];
      }),
      client,
      synthetic: false,
    } satisfies SessionDoc;
    await ctx.c.sessions.insertOne(session);
  }

  const versions = await versionsByKey(ctx.c, session.tasks);
  const tasks = session.tasks.flatMap(({ id, version }) => {
    const task = versions.get(versionKey(id, version));
    return task ? [toPublicTask(task)] : [];
  });
  return {
    session: toSession(session),
    resumed,
    study: { id: study._id, title: study.title, mode: study.mode },
    participantCode: participant.code,
    tasks,
    checkins: study.checkins,
  };
}

/** Ends the participant's session. Ending an ended session changes nothing. */
export async function endSession(
  ctx: AppContext,
  participant: ParticipantDoc,
  sessionId: string,
  reason: 'finished' | 'left',
): Promise<SessionDoc> {
  const now = ctx.now();
  const ended = await ctx.c.sessions.findOneAndUpdate(
    { _id: sessionId, participantId: participant._id, status: 'active' },
    { $set: { status: 'ended', endedAt: now, endReason: reason, lastSeenAt: now } },
    { returnDocument: 'after' },
  );
  if (ended) return ended;
  const existing = await ctx.c.sessions.findOne({ _id: sessionId, participantId: participant._id });
  if (!existing) throw new HttpError(404, 'not_found', 'No such session.');
  return existing;
}

/** Ends active sessions silent for longer than the timeout. Their end time is the last contact. */
export async function endInactiveSessions(
  c: Collections,
  now: Date,
  timeoutMinutes: number,
  filter: { participantId?: string } = {},
): Promise<number> {
  const cutoff = new Date(now.getTime() - timeoutMinutes * 60_000);
  const result = await c.sessions.updateMany(
    { ...filter, status: 'active', lastSeenAt: { $lt: cutoff } },
    [{ $set: { status: 'ended', endReason: 'timeout', endedAt: '$lastSeenAt' } }],
  );
  return result.modifiedCount;
}
