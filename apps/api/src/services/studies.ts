import { createHash, randomInt } from 'node:crypto';

import type {
  EstimationSettings,
  LlmSettings,
  ScheduledSessionInput,
  Signals,
  StudyCreate,
  StudyMode,
  StudyUpdate,
  TaskVersionsResponse,
} from '@tunnelma/shared';
import {
  modelAllowed,
  DEFAULT_ASSIGNMENT,
  DEFAULT_COLLABORATION,
  DEFAULT_GROUPING,
  DEFAULT_SCHEDULE,
  DEFAULT_SUPPORT,
  defaultCheckinConfig,
  JOIN_CODE_ALPHABET,
  newId,
  sessionTitle,
} from '@tunnelma/shared';
import type { z } from 'zod';

import type { AppContext } from '../context';
import type { ConditionDoc, ResearcherDoc, ScheduledSessionDoc, StudyDoc } from '../db';
import { isDuplicateKey } from '../db';
import { HttpError } from '../http';
import { blockSizeOf } from './assignment';
import { byRef, studySlug } from './slugs';
import { latestVersions } from './tasks';

export function generateJoinCode(): string {
  let code = '';
  for (let i = 0; i < 6; i += 1)
    code += JOIN_CODE_ALPHABET.charAt(randomInt(JOIN_CODE_ALPHABET.length));
  return code;
}

export function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * Retries `insert` with a new join code while the code is already taken. A new study's slug is
 * picked again in each try, so a slug taken at the same moment also gets a second chance.
 */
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

export async function findStudy(ctx: AppContext, id: string): Promise<StudyDoc> {
  const study = await ctx.c.studies.findOne({ _id: id });
  if (!study) throw new HttpError(404, 'not_found', 'No such study.');
  return study;
}

/**
 * A study named in a page's link: by its slug, or by its id (older links). Only reads take a
 * slug; every change names the study by id.
 */
export async function findStudyByRef(ctx: AppContext, ref: string): Promise<StudyDoc> {
  const study = await ctx.c.studies.findOne(byRef(ref));
  if (!study) throw new HttpError(404, 'not_found', 'No such study.');
  return study;
}

/** Task sets of a schedule must exist, and be in use unless the study already had them. */
async function checkTaskSets(
  ctx: AppContext,
  schedule: readonly ScheduledSessionInput[],
  had: readonly ScheduledSessionDoc[] = [],
): Promise<void> {
  const ids = [...new Set(schedule.flatMap((s) => (s.taskSetId ? [s.taskSetId] : [])))];
  const sets = await ctx.c.taskSets.find({ _id: { $in: ids } }).toArray();
  const usable = new Set(
    sets
      .filter((set) => set.archivedAt === null || had.some((s) => s.taskSetId === set._id))
      .map((set) => set._id),
  );
  const unknown = ids.filter((id) => !usable.has(id));
  if (unknown.length > 0) {
    throw new HttpError(
      400,
      'unknown_task_set',
      'A session names an unknown or archived task set.',
    );
  }
}

/** The tasks of a task set at their newest versions: what a session gets when the study opens. */
async function fixedTasks(
  ctx: AppContext,
  taskSetId: string | null,
): Promise<{ id: string; version: string }[]> {
  const set = taskSetId ? await ctx.c.taskSets.findOne({ _id: taskSetId }) : null;
  if (!set) return [];
  const latest = await latestVersions(ctx.c, set.taskIds);
  return set.taskIds.flatMap((id) => {
    const version = latest.get(id)?.version;
    return version ? [{ id, version }] : [];
  });
}

function sessionDoc(
  input: ScheduledSessionInput,
  tasks: ScheduledSessionDoc['tasks'] = [],
): ScheduledSessionDoc {
  return {
    title: input.title,
    taskSetId: input.taskSetId,
    opensAt: input.opensAt === null ? null : new Date(input.opensAt),
    minGapHours: input.minGapHours,
    tasks,
  };
}

/**
 * A new schedule for the study. Before it opens, anything can change. Once it has opened, its
 * sessions keep their task sets and fixed versions; titles and opening rules can change, and new
 * sessions can be added at the end (their versions are fixed at once).
 */
async function nextSchedule(
  ctx: AppContext,
  study: StudyDoc,
  input: readonly ScheduledSessionInput[],
): Promise<ScheduledSessionDoc[]> {
  await checkTaskSets(ctx, input, study.schedule);
  if (!study.openedAt) return input.map((s) => sessionDoc(s));
  if (input.length < study.schedule.length) {
    throw new HttpError(
      409,
      'schedule_locked',
      'Sessions can’t be removed once the study has opened.',
    );
  }
  const schedule: ScheduledSessionDoc[] = [];
  for (const [i, session] of input.entries()) {
    const before = study.schedule[i];
    if (before) {
      if (before.taskSetId !== session.taskSetId) {
        throw new HttpError(
          409,
          'schedule_locked',
          'A session’s task set can’t change once the study has opened.',
        );
      }
      schedule.push(sessionDoc(session, before.tasks));
      continue;
    }
    const tasks = await fixedTasks(ctx, session.taskSetId);
    if (tasks.length === 0) {
      throw new HttpError(400, 'empty_session', 'A new session needs a task set with tasks.');
    }
    schedule.push(sessionDoc(session, tasks));
  }
  return schedule;
}

export const NO_SIGNALS: Signals = { mouse: false, face: false, faceBlendshapes: false };

/** Signals and the estimation model must suit the study's mode. */
function checkModeSettings(
  mode: StudyMode,
  signals: Signals,
  estimation: EstimationSettings | null,
): void {
  if (mode === 'course' && (signals.mouse || signals.face || signals.faceBlendshapes)) {
    throw new HttpError(
      400,
      'signals_need_lab',
      'Course studies collect no webcam or mouse signals; switch the study to lab mode first.',
    );
  }
  if (signals.faceBlendshapes && !signals.face) {
    throw new HttpError(
      400,
      'blendshapes_need_face',
      'Facial-expression scores come with the webcam features; turn those on too.',
    );
  }
  if (estimation && !modelAllowed(estimation.model, mode)) {
    throw new HttpError(
      400,
      'model_not_allowed',
      'A course study can only use a course model, which reads no biometric signals.',
    );
  }
}

/** A study can choose only a provider this server has set up. */
function checkProvider(ctx: AppContext, llm: LlmSettings | null | undefined): void {
  if (llm && !ctx.llm[llm.provider]) {
    throw new HttpError(
      400,
      'provider_not_configured',
      `The language model provider ${llm.provider} is not set up on this server.`,
    );
  }
}

/** What must be in place before participants can join. */
async function checkReady(ctx: AppContext, study: StudyDoc): Promise<void> {
  const problems: string[] = [];
  for (const [i, session] of study.schedule.entries()) {
    if ((await fixedTasks(ctx, session.taskSetId)).length === 0 && session.tasks.length === 0) {
      problems.push(`session ${String(i + 1)} has no task set with tasks`);
    }
  }
  const conditions = await ctx.c.conditions.countDocuments({ studyId: study._id });
  if (conditions === 0) problems.push('the study has no condition');
  const groups = await ctx.c.conditions.countDocuments({
    studyId: study._id,
    groupSize: { $gt: 1 },
  });
  if (groups > 0 && study.grouping.method === 'manual' && study.assignment.method !== 'manual') {
    problems.push(
      'manual group formation needs manual assignment, so that each team’s condition is chosen',
    );
  }
  const supports = (
    await ctx.c.conditions.find({ studyId: study._id }, { projection: { support: 1 } }).toArray()
  ).map((c) => c.support);
  if (supports.some((s) => s.type === 'llm') && !study.llm) {
    problems.push('a condition gives generated hints, but no language model is set');
  }
  if (supports.some((s) => s.type === 'llm') && study.llm && !ctx.llm[study.llm.provider]) {
    problems.push(`the provider ${study.llm.provider} is not set up on this server`);
  }
  if (
    supports.some((s) => s.rules.some((r) => r.kind === 'estimated_state')) &&
    !study.estimation
  ) {
    problems.push('a condition uses the estimate rule, but state estimation is off');
  }
  if (study.assignment.method === 'block') {
    const size = blockSizeOf(study.assignment, conditions);
    if (conditions > 0 && size % conditions !== 0) {
      problems.push(
        `the block size (${String(size)}) is not a multiple of the ${String(conditions)} conditions`,
      );
    }
  }
  if (problems.length > 0) {
    throw new HttpError(409, 'not_ready', `The study can’t open yet: ${problems.join('; ')}.`);
  }
}

/** Creates a study in draft status with one session and one condition (no support). */
export async function createStudy(
  ctx: AppContext,
  researcher: ResearcherDoc,
  input: z.output<typeof StudyCreate>,
  options: { synthetic?: boolean } = {},
): Promise<StudyDoc> {
  const schedule = input.schedule ?? [
    { ...DEFAULT_SCHEDULE[0], title: sessionTitle(1, input.language) },
  ];
  const signals = input.signals ?? NO_SIGNALS;
  const estimation = input.estimation ?? null;
  checkModeSettings(input.mode, signals, estimation);
  checkProvider(ctx, input.llm);
  await checkTaskSets(ctx, schedule);
  const now = ctx.now();
  const synthetic = options.synthetic ?? false;
  const base: Omit<StudyDoc, 'joinCode' | 'slug'> = {
    _id: newId(),
    title: input.title,
    description: input.description,
    mode: input.mode,
    language: input.language,
    status: 'draft',
    signals,
    consentVersions: [
      { version: 1, text: input.consentText, sha256: sha256(input.consentText), publishedAt: now },
    ],
    checkins: input.checkins ?? defaultCheckinConfig(input.language),
    schedule: schedule.map((s) => sessionDoc(s)),
    assignment: input.assignment ?? { ...DEFAULT_ASSIGNMENT },
    grouping: input.grouping ?? { ...DEFAULT_GROUPING },
    llm: input.llm ?? null,
    estimation,
    retentionDays: input.retentionDays,
    openedAt: null,
    closedAt: null,
    dataDeletedAt: null,
    createdBy: researcher._id,
    createdAt: now,
    updatedAt: now,
    synthetic,
  };
  const study = await withUniqueJoinCode(async (joinCode) => {
    const doc: StudyDoc = { ...base, joinCode, slug: await studySlug(ctx.c, input.title) };
    await ctx.c.studies.insertOne(doc);
    return doc;
  });
  const condition: ConditionDoc = {
    _id: newId(),
    studyId: study._id,
    name: 'No support',
    support: { ...DEFAULT_SUPPORT, type: 'none' },
    groupSize: 1,
    collaboration: DEFAULT_COLLABORATION,
    createdAt: now,
    synthetic,
  };
  await ctx.c.conditions.insertOne(condition);
  return study;
}

/**
 * Applies changes. A changed consent text becomes a new version; earlier versions stay, because
 * consent records point to them. The mode can change only while the study is a draft; the
 * language participants see, the assignment, group formation, signals, estimation and the
 * language model only before it first opens; after that, generated hints can still be paused and
 * resumed. Generated hints follow a change of language. Opening fixes the task versions; closing records when,
 * so retention can start; reopening cancels that, unless the data is already deleted.
 */
export async function updateStudy(
  ctx: AppContext,
  id: string,
  patch: StudyUpdate,
): Promise<{ before: StudyDoc; after: StudyDoc }> {
  const study = await findStudy(ctx, id);
  if (patch.mode !== undefined && patch.mode !== study.mode && study.status !== 'draft') {
    throw new HttpError(409, 'mode_locked', 'The mode can only change while the study is a draft.');
  }
  const language = patch.language ?? study.language;
  if (language !== study.language && study.openedAt) {
    throw new HttpError(
      409,
      'language_locked',
      'The language participants see can’t change once the study has opened.',
    );
  }
  const assignmentChanged =
    patch.assignment !== undefined &&
    JSON.stringify(patch.assignment) !== JSON.stringify(study.assignment);
  if (assignmentChanged && study.openedAt) {
    throw new HttpError(
      409,
      'assignment_locked',
      'The assignment can’t change once the study has opened.',
    );
  }
  const groupingChanged =
    patch.grouping !== undefined &&
    JSON.stringify(patch.grouping) !== JSON.stringify(study.grouping);
  if (groupingChanged && study.openedAt) {
    throw new HttpError(
      409,
      'grouping_locked',
      'How groups form can’t change once the study has opened.',
    );
  }

  const differs = (key: 'signals' | 'estimation' | 'llm'): boolean =>
    patch[key] !== undefined && JSON.stringify(patch[key]) !== JSON.stringify(study[key]);
  if (study.openedAt && (differs('signals') || differs('estimation'))) {
    throw new HttpError(
      409,
      'settings_locked',
      'Signals and state estimation can’t change once the study has opened.',
    );
  }
  if (study.openedAt && differs('llm')) {
    const onlyPause =
      patch.llm !== null &&
      patch.llm !== undefined &&
      study.llm !== null &&
      JSON.stringify({ ...patch.llm, paused: study.llm.paused }) === JSON.stringify(study.llm);
    if (!onlyPause) {
      throw new HttpError(
        409,
        'llm_locked',
        'Once the study has opened, generated hints can only be paused or resumed.',
      );
    }
  }
  const mode = patch.mode ?? study.mode;
  // Moving a draft to course mode turns its signals off with it.
  const signals = patch.signals ?? (mode === 'course' ? NO_SIGNALS : study.signals);
  const estimation = patch.estimation === undefined ? study.estimation : patch.estimation;
  checkModeSettings(mode, signals, estimation);
  if (patch.llm && patch.llm.provider !== study.llm?.provider) checkProvider(ctx, patch.llm);

  const now = ctx.now();
  const { consentText, schedule, status, ...fields } = patch;
  const set: Partial<StudyDoc> = { updatedAt: now };
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) Object.assign(set, { [key]: value });
  }
  // Generated hints follow a change of the study's language, unless the same change sets them.
  if (study.llm && patch.llm === undefined && language !== study.language) {
    set.llm = { ...study.llm, language };
  }
  if (JSON.stringify(signals) !== JSON.stringify(study.signals)) set.signals = signals;
  if (schedule) set.schedule = await nextSchedule(ctx, study, schedule);
  // Links follow the title until the study opens; then they must keep working.
  if (study.status === 'draft' && patch.title !== undefined && patch.title !== study.title) {
    set.slug = await studySlug(ctx.c, patch.title, study._id);
  }

  if (status !== undefined && status !== study.status) {
    if (status === 'draft') {
      throw new HttpError(
        409,
        'cannot_reopen_draft',
        'An opened study can’t become a draft again.',
      );
    }
    if (status === 'active' && study.dataDeletedAt) {
      throw new HttpError(409, 'data_deleted', 'The study’s data was deleted; it can’t reopen.');
    }
    set.status = status;
    if (status === 'closed') set.closedAt = now;
    if (status === 'active') {
      set.closedAt = null;
      const next: StudyDoc = { ...study, ...set };
      await checkReady(ctx, next);
      if (!study.openedAt) {
        set.openedAt = now;
        set.schedule = await Promise.all(
          next.schedule.map(async (s) => ({ ...s, tasks: await fixedTasks(ctx, s.taskSetId) })),
        );
      }
    }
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
  const updated = await ctx.c.studies
    .findOneAndUpdate({ _id: id }, { $set: set }, { returnDocument: 'after' })
    .catch((error: unknown) => {
      if (!isDuplicateKey(error)) throw error;
      throw new HttpError(
        409,
        'slug_taken',
        'Another study took a title like this one at the same moment. Save again.',
      );
    });
  if (!updated) throw new HttpError(404, 'not_found', 'No such study.');
  return { before: study, after: updated };
}

/** The fields a change touched, for the audit log, such as "title, schedule". */
export function changedFields(before: StudyDoc, after: StudyDoc): string[] {
  const names: [keyof StudyDoc, string][] = [
    ['title', 'title'],
    ['description', 'description'],
    ['mode', 'mode'],
    ['consentVersions', 'consent text'],
    ['checkins', 'check-ins'],
    ['schedule', 'schedule'],
    ['assignment', 'assignment'],
    ['grouping', 'group formation'],
    ['signals', 'signals'],
    ['llm', 'generated hints'],
    ['estimation', 'state estimation'],
    ['retentionDays', 'retention'],
  ];
  // Fixing task versions is its own action (opening, or "use newer versions").
  const plain = (doc: StudyDoc, key: keyof StudyDoc): string =>
    JSON.stringify(
      key === 'schedule' ? doc.schedule.map(({ tasks: _tasks, ...rest }) => rest) : doc[key],
    );
  return names.filter(([key]) => plain(before, key) !== plain(after, key)).map(([, name]) => name);
}

/**
 * Moves an opened study's fixed tasks to their newest versions: an explicit step, because it
 * changes what later sessions get.
 */
export async function useNewerVersions(
  ctx: AppContext,
  id: string,
): Promise<{ study: StudyDoc; changed: TaskVersionsResponse['changed'] }> {
  const study = await findStudy(ctx, id);
  if (!study.openedAt) {
    throw new HttpError(409, 'not_opened', 'A draft study uses the newest versions anyway.');
  }
  const ids = [...new Set(study.schedule.flatMap((s) => s.tasks.map((t) => t.id)))];
  const latest = await latestVersions(ctx.c, ids);
  const changed: TaskVersionsResponse['changed'] = [];
  const schedule = study.schedule.map((session, i) => ({
    ...session,
    tasks: session.tasks.map((task) => {
      const version = latest.get(task.id)?.version ?? task.version;
      if (version !== task.version) {
        changed.push({ session: i + 1, taskId: task.id, from: task.version, to: version });
      }
      return { id: task.id, version };
    }),
  }));
  if (changed.length === 0) return { study, changed };
  const updated = await ctx.c.studies.findOneAndUpdate(
    { _id: id },
    { $set: { schedule, updatedAt: ctx.now() } },
    { returnDocument: 'after' },
  );
  if (!updated) throw new HttpError(404, 'not_found', 'No such study.');
  return { study: updated, changed };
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
    ctx.c.participants
      .aggregate<{ _id: string; n: number }>([{ $match: { joinedAt: { $ne: null } } }, ...group])
      .toArray(),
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
