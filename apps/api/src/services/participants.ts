import { createHash, randomInt } from 'node:crypto';

import type {
  CreateParticipantsResponse,
  JoinInfo,
  JoinRequest,
  JoinResponse,
  ParticipantListItem,
  PersonalLoginResponse,
  ProgressResponse,
} from '@tunnelma/shared';
import { JOIN_CODE_ALPHABET, newId } from '@tunnelma/shared';
import type { z } from 'zod';

import type { AppContext } from '../context';
import type { ConsentDoc, ParticipantDoc, StudyDoc } from '../db';
import { isDuplicateKey, stringValue } from '../db';
import { toParticipant } from '../db/mappers';
import { HttpError } from '../http';
import { assign } from './assignment';
import { pendingAfter } from './questionnaires';
import { isComplete, progressOf } from './schedule';
import { endInactiveSessions } from './sessions';
import { hashToken, newToken } from './tokens';

/** Browsers a participant can use at once; logging in on another drops the oldest. */
const MAX_TOKENS = 10;

/** The signals a participant can agree to: only in lab mode, and only those the study enabled. */
export function offeredSignals(study: StudyDoc): ('mouse' | 'face')[] {
  if (study.mode !== 'lab') return [];
  return (['mouse', 'face'] as const).filter((signal) => study.signals[signal]);
}

/** The open study with this join code. With manual assignment, joining needs a personal code. */
export async function findActiveStudyByCode(ctx: AppContext, code: string): Promise<StudyDoc> {
  const study = await ctx.c.studies.findOne({
    joinCode: code.trim().toUpperCase(),
    status: 'active',
  });
  // Drafts and closed studies look the same as unknown codes.
  if (!study) throw new HttpError(404, 'unknown_code', 'No open study has this code.');
  if (study.assignment.method === 'manual') {
    throw new HttpError(
      409,
      'personal_code_needed',
      'This study gives each participant their own code. Enter the personal code you were given.',
    );
  }
  return study;
}

/** What the consent screen shows of a study. */
export async function joinInfo(ctx: AppContext, study: StudyDoc): Promise<JoinInfo> {
  const consent = study.consentVersions.at(-1);
  if (!consent) throw new Error(`Study ${study._id} has no consent text.`);
  const [groupConditions, llmConditions] = await Promise.all([
    ctx.c.conditions.countDocuments({ studyId: study._id, groupSize: { $gt: 1 } }, { limit: 1 }),
    ctx.c.conditions.countDocuments({ studyId: study._id, 'support.type': 'llm' }, { limit: 1 }),
  ]);
  return {
    studyId: study._id,
    studySlug: study.slug,
    title: study.title,
    mode: study.mode,
    language: study.language,
    consent: { version: consent.version, text: consent.text },
    signals: offeredSignals(study),
    sessions: study.schedule.length,
    groupWork: groupConditions > 0,
    generatedHints: llmConditions > 0 ? (study.llm?.provider ?? null) : null,
  };
}

/** Next participant code of a study from an atomic counter: P001, … or T001, … for tests. */
export async function nextParticipantCode(
  ctx: AppContext,
  studyId: string,
  isTest = false,
): Promise<string> {
  const counter = await ctx.c.counters.findOneAndUpdate(
    { _id: `participants:${studyId}${isTest ? ':test' : ''}` },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after' },
  );
  return `${isTest ? 'T' : 'P'}${String(counter?.seq ?? 1).padStart(3, '0')}`;
}

/** The next team number of a study: 1, 2, 3, … (manual group formation). */
async function nextTeam(ctx: AppContext, studyId: string): Promise<number> {
  const counter = await ctx.c.counters.findOneAndUpdate(
    { _id: `teams:${studyId}` },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after' },
  );
  return counter?.seq ?? 1;
}

/** Eight characters without look-alikes, such as K7MP-4QXT: about 40 bits. */
export function generatePersonalCode(): string {
  let chars = '';
  for (let i = 0; i < 8; i += 1) {
    chars += JOIN_CODE_ALPHABET.charAt(randomInt(JOIN_CODE_ALPHABET.length));
  }
  return `${chars.slice(0, 4)}-${chars.slice(4)}`;
}

/** Only the hash of a personal code is stored. */
export function hashPersonalCode(code: string): string {
  return createHash('sha256').update(code.replace('-', ''), 'utf8').digest('hex');
}

/** Inserts a participant with a new personal code, trying another code if one is taken. */
async function insertWithPersonalCode(
  ctx: AppContext,
  make: (personalCodeHash: string) => ParticipantDoc,
): Promise<{ participant: ParticipantDoc; personalCode: string }> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const personalCode = generatePersonalCode();
    const participant = make(hashPersonalCode(personalCode));
    try {
      await ctx.c.participants.insertOne(participant);
      return { participant, personalCode };
    } catch (error) {
      if (!isDuplicateKey(error)) throw error;
    }
  }
  throw new Error('Could not find a free personal code.');
}

function checkConsent(
  study: StudyDoc,
  input: Pick<z.output<typeof JoinRequest>, 'consentVersion' | 'choices'>,
): StudyDoc['consentVersions'][number] {
  const consent = study.consentVersions.at(-1);
  if (consent?.version !== input.consentVersion) {
    throw new HttpError(
      409,
      'consent_changed',
      'The consent text has changed. Please read it again.',
    );
  }
  const offered = new Set(offeredSignals(study));
  const choices = Object.entries(input.choices).filter(([, value]) => value !== undefined);
  if (choices.some(([signal]) => !offered.has(signal as 'mouse' | 'face'))) {
    throw new HttpError(400, 'invalid_choices', 'This study does not offer that choice.');
  }
  return consent;
}

async function findByPersonalCode(ctx: AppContext, code: string): Promise<ParticipantDoc> {
  const participant = await ctx.c.participants.findOne({
    personalCodeHash: stringValue(hashPersonalCode(code)),
  });
  if (!participant) {
    throw new HttpError(
      404,
      'unknown_code',
      'No participant has this code. Check it and try again.',
    );
  }
  if (participant.withdrawnAt) {
    throw new HttpError(410, 'withdrawn', 'You have withdrawn from this study.');
  }
  return participant;
}

async function openStudyOf(ctx: AppContext, participant: ParticipantDoc): Promise<StudyDoc> {
  const study = await ctx.c.studies.findOne({ _id: participant.studyId });
  if (study?.status !== 'active') {
    throw new HttpError(409, 'study_closed', 'This study is not open at the moment.');
  }
  return study;
}

/**
 * Joins a study after consent: with the study code, as a new participant who gets a personal
 * code to come back with; or with a personal code made in advance.
 */
export async function join(
  ctx: AppContext,
  input: z.output<typeof JoinRequest>,
): Promise<JoinResponse> {
  const now = ctx.now();
  const token = newToken();
  let study: StudyDoc;
  let consent: StudyDoc['consentVersions'][number];
  let participant: ParticipantDoc;
  let personalCode: string | null = null;

  if ('joinCode' in input) {
    study = await findActiveStudyByCode(ctx, input.joinCode);
    consent = checkConsent(study, input);
    const assigned = await assign(ctx.c, study, false);
    const code = await nextParticipantCode(ctx, study._id);
    const made = await insertWithPersonalCode(ctx, (personalCodeHash) => ({
      _id: newId(),
      studyId: study._id,
      code,
      conditionId: assigned.conditionId,
      assignment: { method: assigned.method, block: assigned.block, at: now },
      tokenHashes: [hashToken(token)],
      personalCodeHash,
      isTest: false,
      team: null,
      createdAt: now,
      joinedAt: now,
      withdrawnAt: null,
      dataDeletedAt: null,
      synthetic: false,
    }));
    participant = made.participant;
    personalCode = made.personalCode;
  } else {
    const found = await findByPersonalCode(ctx, input.personalCode);
    study = await openStudyOf(ctx, found);
    consent = checkConsent(study, input);
    if (found.joinedAt) {
      throw new HttpError(409, 'already_joined', 'This code has joined already. Log in with it.');
    }
    const assigned = found.conditionId ? null : await assign(ctx.c, study, found.isTest);
    const updated = await ctx.c.participants.findOneAndUpdate(
      { _id: found._id, joinedAt: null },
      {
        $set: {
          joinedAt: now,
          tokenHashes: [hashToken(token)],
          ...(assigned && {
            conditionId: assigned.conditionId,
            assignment: { method: assigned.method, block: assigned.block, at: now },
          }),
        },
      },
      { returnDocument: 'after' },
    );
    if (!updated) {
      throw new HttpError(409, 'already_joined', 'This code has joined already. Log in with it.');
    }
    participant = updated;
  }

  const record: ConsentDoc = {
    _id: newId(),
    studyId: study._id,
    participantId: participant._id,
    version: consent.version,
    sha256: consent.sha256,
    choices: input.choices,
    givenAt: now,
    withdrawnAt: null,
  };
  await ctx.c.consents.insertOne(record);
  return {
    studyId: study._id,
    studySlug: study.slug,
    participantId: participant._id,
    code: participant.code,
    language: study.language,
    token,
    personalCode,
  };
}

/** Coming back with a personal code: a token for this browser, or the consent step first. */
export async function login(ctx: AppContext, personalCode: string): Promise<PersonalLoginResponse> {
  const participant = await findByPersonalCode(ctx, personalCode);
  const study = await openStudyOf(ctx, participant);
  if (!participant.joinedAt) return { status: 'consent_needed', join: await joinInfo(ctx, study) };
  const token = newToken();
  await ctx.c.participants.updateOne(
    { _id: participant._id },
    { $push: { tokenHashes: { $each: [hashToken(token)], $slice: -MAX_TOKENS } } },
  );
  return {
    status: 'joined',
    studyId: study._id,
    studySlug: study.slug,
    participantId: participant._id,
    code: participant.code,
    language: study.language,
    token,
  };
}

/**
 * Personal codes made in advance, for test participants or for manual assignment. With manual
 * assignment every code carries its condition; test codes may name one in any study. With manual
 * group formation, codes for a group condition come in teams of its group size, `count` teams.
 */
export async function createParticipants(
  ctx: AppContext,
  study: StudyDoc,
  request: { count: number; isTest: boolean; conditionId: string | null; teamSize: number | null },
): Promise<CreateParticipantsResponse> {
  const manual = study.assignment.method === 'manual';
  if (request.conditionId === null && manual) {
    throw new HttpError(400, 'condition_needed', 'With manual assignment, choose a condition.');
  }
  if (request.conditionId !== null && !manual && !request.isTest) {
    throw new HttpError(
      400,
      'condition_not_allowed',
      'This study assigns conditions at random; only test codes can name one.',
    );
  }
  const condition =
    request.conditionId === null
      ? null
      : await ctx.c.conditions.findOne({ _id: request.conditionId, studyId: study._id });
  if (request.conditionId !== null && !condition) {
    throw new HttpError(400, 'unknown_condition', 'No such condition in this study.');
  }
  const groupSize = condition?.groupSize ?? 1;
  if (request.teamSize !== null) {
    if (study.grouping.method !== 'manual') {
      throw new HttpError(400, 'teams_not_used', 'Teams are only for manual group formation.');
    }
    if (request.teamSize !== groupSize) {
      throw new HttpError(
        400,
        'team_size',
        `Teams must have the condition’s group size (${String(groupSize)}).`,
      );
    }
  } else if (study.grouping.method === 'manual' && groupSize > 1) {
    throw new HttpError(
      400,
      'team_needed',
      'This condition works in groups that researchers form: make the codes in teams.',
    );
  }
  const now = ctx.now();
  const made: CreateParticipantsResponse['participants'] = [];
  const perTeam = request.teamSize ?? 1;
  let team: number | null = null;
  for (let i = 0; i < request.count * perTeam; i += 1) {
    if (request.teamSize !== null && i % perTeam === 0) team = await nextTeam(ctx, study._id);
    const code = await nextParticipantCode(ctx, study._id, request.isTest);
    const { participant, personalCode } = await insertWithPersonalCode(ctx, (personalCodeHash) => ({
      _id: newId(),
      studyId: study._id,
      code,
      conditionId: request.conditionId,
      assignment: request.conditionId === null ? null : { method: 'manual', block: null, at: now },
      tokenHashes: [],
      personalCodeHash,
      isTest: request.isTest,
      team,
      createdAt: now,
      joinedAt: null,
      withdrawnAt: null,
      dataDeletedAt: null,
      synthetic: false,
    }));
    made.push({
      id: participant._id,
      code: participant.code,
      personalCode,
      conditionId: participant.conditionId,
      isTest: participant.isTest,
      team: participant.team,
    });
  }
  return { participants: made };
}

/** A study's participants with the sessions they have done and the consent they gave. */
export async function listParticipants(
  ctx: AppContext,
  studyId: string,
): Promise<ParticipantListItem[]> {
  const [participants, sessions, consents] = await Promise.all([
    ctx.c.participants.find({ studyId }).sort({ code: 1 }).toArray(),
    ctx.c.sessions
      .find({ studyId }, { projection: { participantId: 1, index: 1, status: 1, endReason: 1 } })
      .toArray(),
    ctx.c.consents.find({ studyId }, { projection: { participantId: 1, version: 1 } }).toArray(),
  ]);
  const done = new Map<string, Set<number>>();
  for (const s of sessions) {
    if (!isComplete(s)) continue;
    const set = done.get(s.participantId) ?? new Set<number>();
    set.add(s.index);
    done.set(s.participantId, set);
  }
  const consentOf = new Map(consents.map((c) => [c.participantId, c.version]));
  return participants
    .sort((a, b) => Number(a.isTest) - Number(b.isTest) || a.code.localeCompare(b.code))
    .map((p) => ({
      ...toParticipant(p),
      sessionsDone: done.get(p._id)?.size ?? 0,
      consentVersion: consentOf.get(p._id) ?? null,
    }));
}

/** Where the participant is in the schedule. Sessions silent too long are ended first. */
export async function participantProgress(
  ctx: AppContext,
  participant: ParticipantDoc,
  timeoutMinutes: number,
): Promise<ProgressResponse> {
  const study = await ctx.c.studies.findOne({ _id: participant.studyId });
  if (!study) throw new HttpError(404, 'not_found', 'No such study.');
  const now = ctx.now();
  await endInactiveSessions(ctx.c, now, timeoutMinutes, { participantId: participant._id });
  const sessions = await ctx.c.sessions.find({ participantId: participant._id }).toArray();
  const progress = progressOf(study, sessions, { isTest: participant.isTest, now });
  const pending = await pendingAfter(ctx, study, sessions);
  return {
    study: {
      id: study._id,
      title: study.title,
      mode: study.mode,
      language: study.language,
      status: study.status,
    },
    participantCode: participant.code,
    isTest: participant.isTest,
    sessions: progress.sessions.map((s) => ({
      ...s,
      opensAt: s.opensAt?.toISOString() ?? null,
    })),
    pending,
  };
}
