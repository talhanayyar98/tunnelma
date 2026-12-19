/**
 * What the thank-you page shows after a session: kept in sessionStorage for that page only, since
 * the browser forgets the participant when a session is finished.
 */
import type { ProgressResponse } from '@tunnelma/shared';
import { IsoDateTime, ParticipantCode, PersonalCode, StudyLanguage } from '@tunnelma/shared';
import { z } from 'zod';

import { readJson, writeJson } from '../storage';

const KEY = 'tunnelma:finished';

export const Finished = z.object({
  /** The study as the page's link names it: its slug, or its id in older links. */
  study: z.string().min(1).max(80),
  /** The study's language, which the thank-you page uses. */
  language: StudyLanguage.default('en'),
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

export function saveFinished(finished: z.input<typeof Finished>): void {
  writeJson('session', KEY, finished);
}

/** The record of the last session finished in this tab, if it belongs to this study. */
export function loadFinished(study: string): Finished | null {
  const parsed = Finished.safeParse(readJson('session', KEY));
  return parsed.success && parsed.data.study === study ? parsed.data : null;
}
