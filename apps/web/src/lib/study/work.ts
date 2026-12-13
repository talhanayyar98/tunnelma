/**
 * The student's work in a session (current task, code drafts, solved tasks), kept in this
 * browser so a reload or a closed tab does not lose it. The server has the same information as
 * events; this copy only restores the page.
 */
import { HintShownPayload, LivePrompt } from '@tunnelma/shared';
import { z } from 'zod';

import { readJson, removeKey, writeJson } from '../storage';

/** A hint on screen, and how the student rated it. */
export const OpenHint = HintShownPayload.extend({
  rating: z.enum(['helpful', 'not_helpful']).nullable(),
});
export type OpenHint = z.infer<typeof OpenHint>;

/** A collaboration prompt on screen, and when it appeared (session time, ms). */
export const OpenPrompt = LivePrompt.extend({ shownAt: z.number().min(0) });
export type OpenPrompt = z.infer<typeof OpenPrompt>;

/** Prompts remembered as seen, so one that arrives again after a reload is not shown twice. */
export const SEEN_PROMPTS_KEPT = 50;

export const Work = z.object({
  position: z.number().int().min(0),
  tasks: z.record(
    z.string(),
    z.object({ code: z.string(), docVersion: z.number().int().min(0), solved: z.boolean() }),
  ),
  /** Hints on screen, so a reload keeps them. */
  hints: z.array(OpenHint).default([]),
  /** Group sessions: collaboration prompts on screen, and the latest ones already seen. */
  prompts: z.array(OpenPrompt).default([]),
  seenPrompts: z.array(z.string()).default([]),
});
export type Work = z.infer<typeof Work>;

export interface WorkStore {
  load(sessionId: string): Work | null;
  save(sessionId: string, work: Work): void;
  clear(sessionId: string): void;
}

const key = (sessionId: string): string => `tunnelma:work:${sessionId}`;

export const browserWorkStore: WorkStore = {
  load(sessionId) {
    const parsed = Work.safeParse(readJson('local', key(sessionId)));
    return parsed.success ? parsed.data : null;
  },
  save(sessionId, work) {
    writeJson('local', key(sessionId), work);
  },
  clear(sessionId) {
    removeKey('local', key(sessionId));
  },
};
