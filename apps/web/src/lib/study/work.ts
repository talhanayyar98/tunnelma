/**
 * The student's work in a session (current task, code drafts, solved tasks), kept in this
 * browser so a reload or a closed tab does not lose it. The server has the same information as
 * events; this copy only restores the page.
 */
import { z } from 'zod';

import { readJson, removeKey, writeJson } from '../storage';

export const Work = z.object({
  position: z.number().int().min(0),
  tasks: z.record(
    z.string(),
    z.object({ code: z.string(), docVersion: z.number().int().min(0), solved: z.boolean() }),
  ),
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
