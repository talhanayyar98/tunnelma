import { z } from 'zod';

import { Id, IsoDateTime } from '../ids';

/** Version of the event schema. Bump the minor version when adding event types or fields. */
export const SCHEMA_VERSION = '1.0.0';

/** Fields every event carries, as sent by the browser. */
export const envelopeShape = {
  eventId: Id.describe('Unique event id (UUIDv7, made in the browser). Duplicates are dropped.'),
  schemaVersion: z
    .string()
    .regex(/^\d+\.\d+\.\d+$/)
    .describe('Version of the event schema the event follows, such as 1.0.0.'),
  studyId: Id.describe('Study the event belongs to.'),
  sessionId: Id.describe('Session the event belongs to.'),
  participantId: Id.describe('Pseudonymous id of the participant.'),
  groupId: Id.optional().describe('Group id in group sessions; empty for solo sessions.'),
  clientTs: IsoDateTime.describe(
    "Wall-clock time on the participant's device when the event happened (ISO 8601, UTC).",
  ),
  clientMono: z.number().min(0).meta({
    description:
      'Time since the session started, from the browser’s monotonic clock. Not affected by changes to the device clock; continues across page reloads.',
    unit: 'ms',
  }),
  clockOffsetMs: z.number().optional().meta({
    description:
      'Estimated server time minus device time. clientTs plus this gives server-aligned time. Empty before the first clock sync.',
    unit: 'ms',
  }),
};

/** Fields the server adds when it stores an event. */
export const storedShape = {
  serverTs: IsoDateTime.describe('When the server received the event (ISO 8601, UTC).'),
  synthetic: z.boolean().describe('True for demo data made by the seed script.'),
};
