import { z } from 'zod';

import { Id, IsoDateTime } from '../ids';

/**
 * Version of the event schema (CONTRIBUTING.md, "Versions"): minor for new event types and optional
 * fields, major for removing, renaming or changing them, patch for descriptions only.
 */
export const SCHEMA_VERSION = '1.3.0';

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
  groupId: Id.optional().describe(
    'Group of the session (see groups.csv); empty for solo sessions and in the waiting room.',
  ),
  clientTs: IsoDateTime.describe(
    "Wall-clock time on the participant's device when the event happened (ISO 8601, UTC).",
  ),
  clientMono: z.number().min(0).meta({
    description:
      'Time since the session started, from the browser’s monotonic clock. Not affected by changes to the device clock; continues across page reloads.',
    unit: 'ms',
  }),
  pageLoadId: Id.optional().describe(
    'Id of the page load that made the event. With seq it shows lost events. Empty for events made by the server and before schema 1.1.0.',
  ),
  seq: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe(
      'Number of the event within its page load: 1, 2, 3, … A missing number is a lost event. Empty for events made by the server and before schema 1.1.0.',
    ),
  clockOffsetMs: z.number().optional().meta({
    description:
      'Estimated server time minus device time. clientTs plus this gives server-aligned time. Empty before the first clock sync.',
    unit: 'ms',
  }),
};

/** Fields the server adds when it stores an event. */
export const storedShape = {
  serverTs: IsoDateTime.describe('When the server received the event (ISO 8601, UTC).'),
  source: z
    .enum(['client', 'server'])
    .describe(
      "client: made in the participant's browser. server: made by the API, such as support.trigger, or code.edit in group sessions; its clientTs and clientMono are the server's estimate of the participant's time.",
    ),
  synthetic: z.boolean().describe('True for demo data made by the seed script.'),
};
