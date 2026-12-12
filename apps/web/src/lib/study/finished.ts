/**
 * What the thank-you page shows after a session: kept in sessionStorage for that page only, since
 * the browser forgets the participant when a session is finished.
 */
import type { ProgressResponse } from '@tunnelma/shared';
import { Id, IsoDateTime, ParticipantCode, PersonalCode } from '@tunnelma/shared';
import { z } from 'zod';

import { readJson, writeJson } from '../storage';

const KEY = 'tunnelma:finished';

export const Finished = z.object({
  studyId: Id,
  participantCode: ParticipantCode,
  personalCode: PersonalCode.nullable(),
  sessions: z.number().int().min(1),
  done: z.number().int().min(0),
  /** The next session; empty when all are done, or when the progress could not be loaded. */
  next: z
    .object({
      index: z.number().int().min(1),
      title: z.string(),
      opensAt: IsoDateTime.nullable(),
    })
    .nullable(),
});
export type Finished = z.infer<typeof Finished>;

/** The session to do next: one that can start, or the one waiting to open. */
export function nextSession(progress: ProgressResponse): Finished['next'] {
  const next = progress.sessions.find((s) => s.state === 'open' || s.state === 'waiting');
  return next ? { index: next.index, title: next.title, opensAt: next.opensAt } : null;
}

export function saveFinished(finished: Finished): void {
  writeJson('session', KEY, finished);
}

/** The record of the last session finished in this tab, if it belongs to this study. */
export function loadFinished(studyId: string): Finished | null {
  const parsed = Finished.safeParse(readJson('session', KEY));
  return parsed.success && parsed.data.studyId === studyId ? parsed.data : null;
}
