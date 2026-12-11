/**
 * Starting (or continuing) a participant's session in this tab: the tab lock, `POST /sessions`
 * and the event logger. Kept outside React so that a component mounting twice (React does this
 * in development) shares one session instead of starting two.
 */
import { StartSessionResponse } from '@tunnelma/shared';

import { api } from '../api';
import { clientInfo } from '../client-info';
import type { LoggerOptions } from '../logger/logger';
import { Logger } from '../logger/logger';
import type { StoredParticipant } from '../participant';
import { lockTab } from './tab-lock';

export interface ActiveSession {
  participant: StoredParticipant;
  start: StartSessionResponse;
  logger: Logger;
}

export type SessionOutcome = { kind: 'ready'; session: ActiveSession } | { kind: 'locked' };

interface Entry {
  key: string;
  users: number;
  promise: Promise<SessionOutcome>;
  unlock: () => void;
}

let current: Entry | null = null;

/** What the logger needs to know about the session. */
export function loggerOptions(
  participant: StoredParticipant,
  start: StartSessionResponse,
): Pick<LoggerOptions, 'identity' | 'token' | 'startedAt'> {
  return {
    identity: {
      studyId: start.session.studyId,
      sessionId: start.session.id,
      participantId: participant.participantId,
      groupId: start.session.groupId,
    },
    token: participant.token,
    startedAt: start.session.startedAt,
  };
}

async function begin(participant: StoredParticipant, entry: Entry): Promise<SessionOutcome> {
  const unlock = await lockTab(`tunnelma:participant:${participant.participantId}`);
  if (!unlock) return { kind: 'locked' };
  entry.unlock = unlock;
  const start = await api('/sessions', {
    method: 'POST',
    token: participant.token,
    body: { client: clientInfo() },
    schema: StartSessionResponse,
  });
  const logger = await Logger.open(loggerOptions(participant, start));
  if (!start.resumed) {
    logger.log('session.start', {
      sessionIndex: start.session.index,
      taskIds: start.tasks.map((t) => t.id),
    });
  }
  return { kind: 'ready', session: { participant, start, logger } };
}

/** Starts the session, or joins the start already under way in this tab. */
export function acquireSession(participant: StoredParticipant): Promise<SessionOutcome> {
  if (current?.key === participant.participantId) {
    current.users++;
    return current.promise;
  }
  const entry: Entry = {
    key: participant.participantId,
    users: 1,
    promise: Promise.resolve({ kind: 'locked' }),
    unlock: () => undefined,
  };
  entry.promise = begin(participant, entry);
  entry.promise.catch(() => {
    // A failed start is not kept, so trying again starts afresh.
    if (current === entry) current = null;
    entry.unlock();
  });
  current = entry;
  return entry.promise;
}

/** The page no longer shows the session. Closed unless the page shows it again right away. */
export function releaseSession(participant: StoredParticipant): void {
  const entry = current;
  if (entry?.key !== participant.participantId) return;
  entry.users--;
  setTimeout(() => {
    if (entry.users > 0 || current !== entry) return;
    current = null;
    void entry.promise
      .then((outcome) => {
        if (outcome.kind === 'ready') outcome.session.logger.close();
      })
      .catch(() => undefined)
      .finally(() => {
        entry.unlock();
      });
  }, 0);
}

/** After the session has ended: let go of the lock and forget it. */
export function forgetSession(): void {
  const entry = current;
  current = null;
  entry?.unlock();
}
