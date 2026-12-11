import type { JoinInfo, JoinRequest, JoinResponse } from '@tunnelma/shared';
import { newId } from '@tunnelma/shared';

import type { AppContext } from '../context';
import type { ConsentDoc, ParticipantDoc, StudyDoc } from '../db';
import { HttpError } from '../http';
import { hashToken, newToken } from './tokens';

/** The signals a participant can agree to: only in lab mode, and only those the study enabled. */
export function offeredSignals(study: StudyDoc): ('mouse' | 'face')[] {
  if (study.mode !== 'lab') return [];
  return (['mouse', 'face'] as const).filter((signal) => study.signals[signal]);
}

export async function findActiveStudyByCode(ctx: AppContext, code: string): Promise<StudyDoc> {
  const study = await ctx.c.studies.findOne({
    joinCode: code.trim().toUpperCase(),
    status: 'active',
  });
  // Drafts and closed studies look the same as unknown codes.
  if (!study) throw new HttpError(404, 'unknown_code', 'No open study has this code.');
  return study;
}

export function joinInfo(study: StudyDoc): JoinInfo {
  const consent = study.consentVersions.at(-1);
  if (!consent) throw new Error(`Study ${study._id} has no consent text.`);
  return {
    studyId: study._id,
    title: study.title,
    mode: study.mode,
    consent: { version: consent.version, text: consent.text },
    signals: offeredSignals(study),
  };
}

/** Next participant code of a study: P001, P002, … from an atomic counter. */
export async function nextParticipantCode(ctx: AppContext, studyId: string): Promise<string> {
  const counter = await ctx.c.counters.findOneAndUpdate(
    { _id: `participants:${studyId}` },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after' },
  );
  return `P${String(counter?.seq ?? 1).padStart(3, '0')}`;
}

/** Creates a pseudonymous participant and their consent record. */
export async function join(ctx: AppContext, input: JoinRequest): Promise<JoinResponse> {
  const study = await findActiveStudyByCode(ctx, input.joinCode);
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
  const condition = await ctx.c.conditions.findOne(
    { studyId: study._id },
    { sort: { createdAt: 1 } },
  );
  if (!condition) throw new Error(`Study ${study._id} has no condition.`);

  const now = ctx.now();
  const token = newToken();
  const participant: ParticipantDoc = {
    _id: newId(),
    studyId: study._id,
    code: await nextParticipantCode(ctx, study._id),
    conditionId: condition._id,
    tokenHash: hashToken(token),
    isTest: false,
    createdAt: now,
    withdrawnAt: null,
    synthetic: false,
  };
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
  await ctx.c.participants.insertOne(participant);
  await ctx.c.consents.insertOne(record);
  return { studyId: study._id, participantId: participant._id, code: participant.code, token };
}
