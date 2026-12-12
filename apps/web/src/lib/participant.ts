/**
 * The participant this browser joined as. The token is the only proof of identity, so it is
 * kept in localStorage: closing the tab and coming back continues the same session. The personal
 * code is kept too, to show it again until the participant finishes a session; after that the
 * browser forgets them, and the code is how they come back.
 */
import { Id, ParticipantCode, PersonalCode } from '@tunnelma/shared';
import { z } from 'zod';

import { readJson, removeKey, writeJson } from './storage';

const KEY = 'tunnelma:participant';

export const StoredParticipant = z.object({
  studyId: Id,
  participantId: Id,
  code: ParticipantCode,
  token: z.string().min(32),
  /** Empty if not known, such as for a participant who joined before personal codes existed. */
  personalCode: PersonalCode.nullable().default(null),
});
export type StoredParticipant = z.infer<typeof StoredParticipant>;

export function saveParticipant(participant: z.input<typeof StoredParticipant>): void {
  writeJson('local', KEY, participant);
}

/** The participant of this study, or null if this browser has not joined it. */
export function loadParticipant(studyId: string): StoredParticipant | null {
  const parsed = StoredParticipant.safeParse(readJson('local', KEY));
  return parsed.success && parsed.data.studyId === studyId ? parsed.data : null;
}

export function clearParticipant(): void {
  removeKey('local', KEY);
}
