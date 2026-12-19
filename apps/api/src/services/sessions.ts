import type {
  ConsentChoices,
  SessionClient,
  Signals,
  StartSessionResponse,
} from '@tunnelma/shared';
import { newId } from '@tunnelma/shared';

import type { AppContext } from '../context';
import type { Collections, ParticipantDoc, SessionDoc, StudyDoc } from '../db';
import { toSession } from '../db/mappers';
import { HttpError } from '../http';
import { dueForms, pendingAfter } from './questionnaires';
import { progressOf } from './schedule';
import { toPublicTask, versionKey, versionsByKey } from './tasks';

/**
 * Starts the participant's next scheduled session, or continues their active one (after a
 * reload, for example). An active session silent longer than the timeout is ended first; starting
 * that scheduled session again makes a new attempt. Questionnaires still to answer after the last
 * session come first.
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
  const conditionId = participant.conditionId;
  if (!participant.joinedAt || !conditionId) {
    throw new HttpError(409, 'not_joined', 'Please join the study first.');
  }
  const condition = await ctx.c.conditions.findOne({ _id: conditionId });
  if (!condition) throw new Error(`Participant ${participant._id} has no condition.`);
  const now = ctx.now();
  await endInactiveSessions(ctx.c, now, timeoutMinutes, { participantId: participant._id });

  let session = await ctx.c.sessions.findOneAndUpdate(
    { participantId: participant._id, status: 'active' },
    { $set: { lastSeenAt: now } },
    { returnDocument: 'after' },
  );
  const resumed = session !== null;
  if (!session) {
    const sessions = await ctx.c.sessions.find({ participantId: participant._id }).toArray();
    const { next } = progressOf(study, sessions, { isTest: participant.isTest, now });
    if (await pendingAfter(ctx, study, sessions)) {
      throw new HttpError(
        409,
        'questionnaire_pending',
        'Please answer the questionnaire about your last session first.',
      );
    }
    if (!next) {
      throw new HttpError(409, 'all_sessions_done', 'You have done every session of this study.');
    }
    if (!next.open) {
      throw new HttpError(
        409,
        'session_not_open',
        `Session ${String(next.index)} is not open yet.`,
        { opensAt: next.opensAt?.toISOString() ?? null },
      );
    }
    const scheduled = study.schedule[next.index - 1];
    if (!scheduled || scheduled.tasks.length === 0) {
      throw new HttpError(
        409,
        'no_tasks',
        'This session has no tasks yet. Please ask the research team.',
      );
    }
    session = {
      _id: newId(),
      studyId: study._id,
      participantId: participant._id,
      conditionId,
      groupId: null,
      // In a group condition the session starts in the waiting room (see live/waiting-room.ts).
      groupState: condition.groupSize > 1 ? 'waiting' : null,
      index: next.index,
      attempt: next.attempt,
      status: 'active',
      startedAt: now,
      endedAt: null,
      endReason: null,
      lastSeenAt: now,
      tasks: scheduled.tasks,
      client,
      rejectedEvents: 0,
      synthetic: false,
    } satisfies SessionDoc;
    await ctx.c.sessions.insertOne(session);
  }

  const [versions, questionnaires, consent] = await Promise.all([
    versionsByKey(ctx.c, session.tasks),
    dueForms(ctx, study, session, 'pre'),
    study.mode === 'lab'
      ? ctx.c.consents.findOne({ participantId: participant._id }, { sort: { givenAt: -1 } })
      : null,
  ]);
  const tasks = session.tasks.flatMap(({ id, version }) => {
    const task = versions.get(versionKey(id, version));
    return task ? [toPublicTask(task)] : [];
  });
  return {
    session: toSession(session),
    resumed,
    study: { id: study._id, title: study.title, mode: study.mode, language: study.language },
    scheduled: {
      title: study.schedule[session.index - 1]?.title ?? `Session ${String(session.index)}`,
      count: study.schedule.length,
    },
    participantCode: participant.code,
    tasks,
    checkins: study.checkins,
    groupSize: condition.groupSize,
    questionnaires,
    generatedHints: condition.support.type === 'llm' ? (study.llm?.provider ?? null) : null,
    signals: sessionSignals(study, consent?.choices ?? null),
  };
}

/** The signals a session records: in lab mode, those the study enables and the participant chose. */
export function sessionSignals(
  study: Pick<StudyDoc, 'mode' | 'signals'>,
  choices: ConsentChoices | null,
): Signals {
  const lab = study.mode === 'lab';
  const mouse = lab && study.signals.mouse && choices?.mouse === true;
  const face = lab && study.signals.face && choices?.face === true;
  return { mouse, face, faceBlendshapes: face && study.signals.faceBlendshapes };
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
