/** Events the server makes in a member's session: stamped with the server's time. */
import type { EventType, PayloadOf } from '@tunnelma/shared';
import { ClientEvent, newId, SCHEMA_VERSION } from '@tunnelma/shared';

import type { EventDoc } from '../db';
import { toEventDoc } from '../db/mappers';

/** The member session an event belongs to. */
export interface MemberSession {
  participantId: string;
  sessionId: string;
  studyId: string;
  startedAt: Date;
  synthetic: boolean;
}

/**
 * A server-made event of a member's session. Its clientTs is the server's time and its
 * clientMono the time since the session started, as for other server-made events. Throws if the
 * event does not match its schema.
 */
export function memberEvent<T extends EventType>(
  member: MemberSession,
  groupId: string | null,
  type: T,
  payload: PayloadOf<T>,
  now: Date,
  eventId: string = newId(now.getTime()),
): EventDoc {
  const event = ClientEvent.parse({
    eventId,
    schemaVersion: SCHEMA_VERSION,
    studyId: member.studyId,
    sessionId: member.sessionId,
    participantId: member.participantId,
    ...(groupId !== null && { groupId }),
    clientTs: now.toISOString(),
    clientMono: Math.max(0, now.getTime() - member.startedAt.getTime()),
    type,
    payload,
  });
  return toEventDoc(event, now, member.synthetic, 'server');
}
