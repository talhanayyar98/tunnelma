/**
 * The participant this browser joined as. The token is the only proof of identity, so it is
 * kept in localStorage: closing the tab and coming back continues the same session. The personal
 * code is kept too, to show it again until the participant finishes a session; after that the
 * browser forgets them, and the code is how they come back.
 */
import { Id, ParticipantCode, PersonalCode, Slug, StudyLanguage } from '@tunnelma/shared';
import { z } from 'zod';

import { readJson, removeKey, writeJson } from './storage';

const KEY = 'tunnelma:participant';

export const StoredParticipant = z.object({
  studyId: Id,
  /** The study's name in links; empty for a participant who joined before studies had one. */
  studySlug: Slug.nullable().default(null),
  participantId: Id,
  code: ParticipantCode,
  /** The language of the study's pages; English for someone who joined before studies had one. */
  language: StudyLanguage.default('en'),
  token: z.string().min(32),
  /** Empty if not known, such as for a participant who joined before personal codes existed. */
  personalCode: PersonalCode.nullable().default(null),
});
export type StoredParticipant = z.infer<typeof StoredParticipant>;

export function saveParticipant(participant: z.input<typeof StoredParticipant>): void {
  writeJson('local', KEY, participant);
}

/**
 * The participant of a study, or null if this browser has not joined it. `study` is the study's
 * id, or its slug as the participant's links name it.
 */
export function loadParticipant(study: string): StoredParticipant | null {
  const parsed = StoredParticipant.safeParse(readJson('local', KEY));
  if (!parsed.success) return null;
  return parsed.data.studyId === study || parsed.data.studySlug === study ? parsed.data : null;
}

/** The participant's own study page: by slug, or by id for someone who joined before slugs. */
export function studyPath(participant: Pick<StoredParticipant, 'studyId' | 'studySlug'>): string {
  return `/study/${participant.studySlug ?? participant.studyId}`;
}

/**
 * Where a participant lands after withdrawing. The browser has forgotten them by then, so the
 * address carries the study's language.
 */
export function withdrawnPath(study: string, language: StudyLanguage): string {
  return `/study/${study}/withdrawn${language === 'en' ? '' : `?lang=${language}`}`;
}

export function clearParticipant(): void {
  removeKey('local', KEY);
}
