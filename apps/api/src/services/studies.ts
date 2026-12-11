import { createHash, randomInt } from 'node:crypto';

import type { StudyCreate, StudyUpdate } from '@tunnelma/shared';
import { DEFAULT_CHECKIN_CONFIG, JOIN_CODE_ALPHABET, newId } from '@tunnelma/shared';
import type { z } from 'zod';

import type { AppContext } from '../context';
import type { ConditionDoc, ResearcherDoc, StudyDoc } from '../db';
import { isDuplicateKey } from '../db';
import { HttpError } from '../http';

export function generateJoinCode(): string {
  let code = '';
  for (let i = 0; i < 6; i += 1)
    code += JOIN_CODE_ALPHABET.charAt(randomInt(JOIN_CODE_ALPHABET.length));
  return code;
}

export function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** Retries `insert` with a new join code while the code is already taken. */
async function withUniqueJoinCode<T>(insert: (code: string) => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      return await insert(generateJoinCode());
    } catch (error) {
      if (!isDuplicateKey(error)) throw error;
    }
  }
  throw new Error('Could not find a free join code.');
}

/** Tasks must exist, appear once, and be active unless the study already had them. */
async function checkTasks(ctx: AppContext, taskIds: string[], had: string[] = []): Promise<void> {
  const heads = await ctx.c.tasks.find({ _id: { $in: taskIds } }).toArray();
  const usable = new Set(
    heads.filter((h) => h.status === 'active' || had.includes(h._id)).map((h) => h._id),
  );
  const unknown = taskIds.filter((id) => !usable.has(id));
  if (unknown.length > 0) {
    throw new HttpError(400, 'unknown_task', `Unknown task: ${unknown.join(', ')}.`);
  }
  if (new Set(taskIds).size !== taskIds.length) {
    throw new HttpError(400, 'duplicate_task', 'A task can appear only once in a study.');
  }
}

export async function findStudy(ctx: AppContext, id: string): Promise<StudyDoc> {
  const study = await ctx.c.studies.findOne({ _id: id });
  if (!study) throw new HttpError(404, 'not_found', 'No such study.');
  return study;
}

/** Creates a study in draft status with one default condition (no support). */
export async function createStudy(
  ctx: AppContext,
  researcher: ResearcherDoc,
  input: z.output<typeof StudyCreate>,
  options: { synthetic?: boolean } = {},
): Promise<StudyDoc> {
  await checkTasks(ctx, input.taskIds);
  const now = ctx.now();
  const synthetic = options.synthetic ?? false;
  const base: Omit<StudyDoc, 'joinCode'> = {
    _id: newId(),
    title: input.title,
    description: input.description,
    mode: input.mode,
    status: 'draft',
    signals: { mouse: false, face: false },
    consentVersions: [
      { version: 1, text: input.consentText, sha256: sha256(input.consentText), publishedAt: now },
    ],
    checkins: input.checkins ?? DEFAULT_CHECKIN_CONFIG,
    taskIds: input.taskIds,
    retentionDays: input.retentionDays,
    createdBy: researcher._id,
    createdAt: now,
    updatedAt: now,
    synthetic,
  };
  const study = await withUniqueJoinCode(async (joinCode) => {
    const doc: StudyDoc = { ...base, joinCode };
    await ctx.c.studies.insertOne(doc);
    return doc;
  });
  const condition: ConditionDoc = {
    _id: newId(),
    studyId: study._id,
    name: 'Default',
    support: { type: 'none' },
    groupSize: 1,
    createdAt: now,
    synthetic,
  };
  await ctx.c.conditions.insertOne(condition);
  return study;
}

/**
 * Applies changes. A changed consent text becomes a new version; earlier versions stay, because
 * consent records point to them. The mode can change only while the study is a draft.
 */
export async function updateStudy(
  ctx: AppContext,
  id: string,
  patch: StudyUpdate,
): Promise<StudyDoc> {
  const study = await findStudy(ctx, id);
  if (patch.mode !== undefined && patch.mode !== study.mode && study.status !== 'draft') {
    throw new HttpError(409, 'mode_locked', 'The mode can only change while the study is a draft.');
  }
  if (patch.taskIds) await checkTasks(ctx, patch.taskIds, study.taskIds);

  const now = ctx.now();
  const { consentText, ...fields } = patch;
  const set: Partial<StudyDoc> = { updatedAt: now };
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) Object.assign(set, { [key]: value });
  }
  const current = study.consentVersions.at(-1);
  if (consentText !== undefined && consentText !== current?.text) {
    set.consentVersions = [
      ...study.consentVersions,
      {
        version: (current?.version ?? 0) + 1,
        text: consentText,
        sha256: sha256(consentText),
        publishedAt: now,
      },
    ];
  }
  const updated = await ctx.c.studies.findOneAndUpdate(
    { _id: id },
    { $set: set },
    { returnDocument: 'after' },
  );
  if (!updated) throw new HttpError(404, 'not_found', 'No such study.');
  return updated;
}

export async function newJoinCode(ctx: AppContext, id: string): Promise<StudyDoc> {
  await findStudy(ctx, id);
  return withUniqueJoinCode(async (joinCode) => {
    const updated = await ctx.c.studies.findOneAndUpdate(
      { _id: id },
      { $set: { joinCode, updatedAt: ctx.now() } },
      { returnDocument: 'after' },
    );
    if (!updated) throw new HttpError(404, 'not_found', 'No such study.');
    return updated;
  });
}

/** Number of participants and sessions per study. */
export async function studyCounts(
  ctx: AppContext,
): Promise<Map<string, { participants: number; sessions: number }>> {
  const counts = new Map<string, { participants: number; sessions: number }>();
  const group = [{ $group: { _id: '$studyId', n: { $sum: 1 } } }];
  const [participants, sessions] = await Promise.all([
    ctx.c.participants.aggregate<{ _id: string; n: number }>(group).toArray(),
    ctx.c.sessions.aggregate<{ _id: string; n: number }>(group).toArray(),
  ]);
  const entry = (id: string) => {
    let value = counts.get(id);
    if (!value) {
      value = { participants: 0, sessions: 0 };
      counts.set(id, value);
    }
    return value;
  };
  for (const row of participants) entry(row._id).participants = row.n;
  for (const row of sessions) entry(row._id).sessions = row.n;
  return counts;
}
