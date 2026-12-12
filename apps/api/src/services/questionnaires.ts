/**
 * Questionnaires of a study, and their answers. A questionnaire is asked before a session, after
 * it, or once after the last session. Once anyone has answered it, or the study has opened, a
 * change to its instructions or items becomes a new version, so every answer can be read against
 * the exact items shown. Answers are checked here and stored as `questionnaire.response` events.
 */
import { createHash } from 'node:crypto';

import type {
  ProgressResponse,
  QuestionnaireForm,
  QuestionnaireInput,
  QuestionnaireSubmitRequest,
  QuestionnaireSubmitResponse,
} from '@tunnelma/shared';
import {
  checkAnswers,
  ClientEvent,
  idFromBytes,
  newId,
  SCHEMA_VERSION,
  storedAnswers,
} from '@tunnelma/shared';

import type { AppContext } from '../context';
import type { ParticipantDoc, QuestionnaireDoc, SessionDoc, StudyDoc } from '../db';
import { isDuplicateKey } from '../db';
import { toEventDoc } from '../db/mappers';
import { HttpError } from '../http';
import { findStudy } from './studies';

/** The most questionnaires a study can have. */
export const MAX_QUESTIONNAIRES = 20;

const WHEN_ORDER = { pre: 0, post: 1, end: 2 } as const;

export function listQuestionnaires(ctx: AppContext, studyId: string): Promise<QuestionnaireDoc[]> {
  return ctx.c.questionnaires.find({ studyId }).sort({ order: 1, _id: 1 }).toArray();
}

export async function findQuestionnaire(
  ctx: AppContext,
  id: string,
): Promise<{ questionnaire: QuestionnaireDoc; study: StudyDoc }> {
  const questionnaire = await ctx.c.questionnaires.findOne({ _id: id });
  if (!questionnaire) throw new HttpError(404, 'not_found', 'No such questionnaire.');
  return { questionnaire, study: await findStudy(ctx, questionnaire.studyId) };
}

/** `end` questionnaires are asked once, so they are never limited to some sessions. */
function sessionsOf(input: QuestionnaireInput): number[] | null {
  if (input.when === 'end' || input.sessions === null) return null;
  return [...new Set(input.sessions)].sort((a, b) => a - b);
}

export async function createQuestionnaire(
  ctx: AppContext,
  studyId: string,
  input: QuestionnaireInput,
): Promise<QuestionnaireDoc> {
  const study = await findStudy(ctx, studyId);
  const existing = await listQuestionnaires(ctx, studyId);
  if (existing.length >= MAX_QUESTIONNAIRES) {
    throw new HttpError(
      409,
      'too_many',
      `A study can have at most ${String(MAX_QUESTIONNAIRES)} questionnaires.`,
    );
  }
  const now = ctx.now();
  const questionnaire: QuestionnaireDoc = {
    _id: newId(),
    studyId,
    title: input.title,
    when: input.when,
    sessions: sessionsOf(input),
    order: Math.max(-1, ...existing.map((q) => q.order)) + 1,
    versions: [
      { version: 1, instructions: input.instructions, items: input.items, publishedAt: now },
    ],
    createdAt: now,
    updatedAt: now,
    synthetic: study.synthetic,
  };
  await ctx.c.questionnaires.insertOne(questionnaire);
  return questionnaire;
}

function isAnswered(ctx: AppContext, questionnaireId: string, version?: number): Promise<boolean> {
  return ctx.c.events
    .findOne(
      {
        type: 'questionnaire.response',
        'payload.questionnaireId': questionnaireId,
        ...(version !== undefined && { 'payload.version': version }),
      },
      { projection: { _id: 1 } },
    )
    .then((found) => found !== null);
}

/**
 * Saves a questionnaire. Changed instructions or items replace the current version while nobody
 * has answered it and the study is a draft; otherwise they become a new version.
 */
export async function updateQuestionnaire(
  ctx: AppContext,
  id: string,
  input: QuestionnaireInput,
): Promise<{ before: QuestionnaireDoc; after: QuestionnaireDoc; newVersion: boolean }> {
  const { questionnaire, study } = await findQuestionnaire(ctx, id);
  const current = questionnaire.versions.at(-1);
  if (!current) throw new Error(`Questionnaire ${id} has no version.`);
  const now = ctx.now();
  const changed =
    input.instructions !== current.instructions ||
    JSON.stringify(input.items) !== JSON.stringify(current.items);
  const newVersion =
    changed && (study.openedAt !== null || (await isAnswered(ctx, id, current.version)));
  const content = { instructions: input.instructions, items: input.items, publishedAt: now };
  const versions = !changed
    ? questionnaire.versions
    : newVersion
      ? [...questionnaire.versions, { version: current.version + 1, ...content }]
      : [...questionnaire.versions.slice(0, -1), { version: current.version, ...content }];
  const after = await ctx.c.questionnaires.findOneAndUpdate(
    { _id: id },
    {
      $set: {
        title: input.title,
        when: input.when,
        sessions: sessionsOf(input),
        versions,
        updatedAt: now,
      },
    },
    { returnDocument: 'after' },
  );
  if (!after) throw new HttpError(404, 'not_found', 'No such questionnaire.');
  return { before: questionnaire, after, newVersion };
}

export async function deleteQuestionnaire(ctx: AppContext, id: string): Promise<QuestionnaireDoc> {
  const { questionnaire } = await findQuestionnaire(ctx, id);
  if (await isAnswered(ctx, id)) {
    throw new HttpError(
      409,
      'questionnaire_in_use',
      'Participants have answered this questionnaire, so it can’t be removed.',
    );
  }
  await ctx.c.questionnaires.deleteOne({ _id: id });
  return questionnaire;
}

/** The current version, as a participant receives it. */
export function toForm(doc: QuestionnaireDoc): QuestionnaireForm {
  const current = doc.versions.at(-1);
  if (!current) throw new Error(`Questionnaire ${doc._id} has no version.`);
  return {
    questionnaireId: doc._id,
    version: current.version,
    title: doc.title,
    when: doc.when,
    instructions: current.instructions,
    items: current.items,
  };
}

type SessionFacts = Pick<SessionDoc, '_id' | 'index' | 'status' | 'endReason' | 'endedAt'>;

/**
 * Whether a questionnaire is asked around this session: `pre` ones while it runs, `post` and
 * `end` ones once it was finished. Those added after the session ended are not asked after it.
 * The participant's newer sessions are checked by the caller.
 */
export function isDue(
  q: Pick<QuestionnaireDoc, 'when' | 'sessions' | 'createdAt'>,
  session: SessionFacts,
  sessionCount: number,
): boolean {
  if (q.sessions !== null && q.when !== 'end' && !q.sessions.includes(session.index)) return false;
  if (q.when === 'pre') return session.status === 'active';
  const finished = session.status === 'ended' && session.endReason === 'finished';
  if (!finished || !session.endedAt || q.createdAt > session.endedAt) return false;
  return q.when === 'post' || session.index === sessionCount;
}

/** Questionnaires asked before (`pre`) or after a session that it has no answer to yet. */
export async function dueForms(
  ctx: AppContext,
  study: Pick<StudyDoc, '_id' | 'schedule'>,
  session: SessionFacts,
  moment: 'pre' | 'after',
): Promise<QuestionnaireForm[]> {
  const [questionnaires, answered] = await Promise.all([
    listQuestionnaires(ctx, study._id),
    ctx.c.events.distinct('payload.questionnaireId', {
      sessionId: session._id,
      type: 'questionnaire.response',
    }),
  ]);
  const done = new Set<unknown>(answered);
  return questionnaires
    .filter(
      (q) =>
        (moment === 'pre') === (q.when === 'pre') &&
        !done.has(q._id) &&
        isDue(q, session, study.schedule.length),
    )
    .sort((a, b) => WHEN_ORDER[a.when] - WHEN_ORDER[b.when] || a.order - b.order)
    .map(toForm);
}

/** The questionnaires still to answer after the participant's newest session, if any. */
export async function pendingAfter(
  ctx: AppContext,
  study: Pick<StudyDoc, '_id' | 'schedule'>,
  sessions: readonly SessionFacts[],
): Promise<ProgressResponse['pending']> {
  const newest = sessions.reduce<SessionFacts | null>(
    (latest, s) => (!latest || s._id > latest._id ? s : latest),
    null,
  );
  if (!newest) return null;
  const questionnaires = await dueForms(ctx, study, newest, 'after');
  return questionnaires.length > 0
    ? { sessionId: newest._id, sessionIndex: newest.index, questionnaires }
    : null;
}

const digest = (text: string): Uint8Array => createHash('sha256').update(text).digest();

/**
 * Checks a participant's answers and stores them. Each questionnaire is answered once per
 * session: sending the same one again (a retry after a lost response) stores nothing.
 */
export async function submitQuestionnaire(
  ctx: AppContext,
  participant: ParticipantDoc,
  sessionId: string,
  request: QuestionnaireSubmitRequest,
): Promise<QuestionnaireSubmitResponse> {
  const session = await ctx.c.sessions.findOne({ _id: sessionId, participantId: participant._id });
  if (!session) throw new HttpError(404, 'not_found', 'No such session.');
  const [study, questionnaire, newer] = await Promise.all([
    findStudy(ctx, session.studyId),
    ctx.c.questionnaires.findOne({ _id: request.questionnaireId, studyId: session.studyId }),
    ctx.c.sessions.findOne(
      { participantId: participant._id, _id: { $gt: session._id } },
      { projection: { _id: 1 } },
    ),
  ]);
  if (!questionnaire) throw new HttpError(404, 'not_found', 'No such questionnaire.');
  const version = questionnaire.versions.find((v) => v.version === request.version);
  if (!version) throw new HttpError(404, 'not_found', 'No such questionnaire version.');
  if (newer || !isDue(questionnaire, session, study.schedule.length)) {
    throw new HttpError(409, 'not_due', 'This questionnaire is not asked now.');
  }
  const problems = checkAnswers(version.items, request.answers);
  if (problems.length > 0) {
    throw new HttpError(400, 'invalid_answers', 'Some answers are missing or not valid.', {
      problems,
    });
  }

  const now = ctx.now();
  const event = ClientEvent.parse({
    eventId: idFromBytes(
      session.startedAt.getTime(),
      digest(`${session._id}:questionnaire:${questionnaire._id}`),
    ),
    schemaVersion: SCHEMA_VERSION,
    studyId: session.studyId,
    sessionId: session._id,
    participantId: participant._id,
    ...(session.groupId && { groupId: session.groupId }),
    clientTs: now.toISOString(),
    clientMono: Math.max(0, now.getTime() - session.startedAt.getTime()),
    type: 'questionnaire.response',
    payload: {
      questionnaireId: questionnaire._id,
      version: version.version,
      when: questionnaire.when,
      answers: storedAnswers(version.items, request.answers),
      durationMs: request.durationMs,
    },
  });
  try {
    await ctx.c.events.insertOne(toEventDoc(event, now, session.synthetic, 'server'));
  } catch (error) {
    if (isDuplicateKey(error)) return { stored: false };
    throw error;
  }
  if (session.status === 'active') {
    await ctx.c.sessions.updateOne({ _id: session._id }, { $set: { lastSeenAt: now } });
  }
  return { stored: true };
}
