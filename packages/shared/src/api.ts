/** Request and response bodies of the API, shared by the web app and the API. */
import { z } from 'zod';

import { CheckinConfig } from './checkins';
import {
  ConsentChoices,
  JoinCode,
  ParticipantCode,
  Researcher,
  Session,
  SessionClient,
  Study,
  StudyMode,
  StudyStatus,
} from './entities';
import type { StoredEvent } from './events';
import { Id, IsoDateTime } from './ids';
import { BATCH_MAX_EVENTS } from './limits';
import { Task, TaskId, TaskSummary } from './tasks';

// Researcher authentication

export const LoginRequest = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(200),
});
export type LoginRequest = z.infer<typeof LoginRequest>;

export const MeResponse = z.object({ researcher: Researcher });
export type MeResponse = z.infer<typeof MeResponse>;

// Studies (researchers)

const consentText = z.string().trim().min(1).max(20_000);

export const StudyCreate = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(5_000).default(''),
  mode: StudyMode,
  consentText,
  checkins: CheckinConfig.optional(),
  taskIds: z.array(TaskId).max(50).default([]),
  retentionDays: z.number().int().min(1).nullable().default(null),
});
export type StudyCreate = z.input<typeof StudyCreate>;

export const StudyUpdate = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().max(5_000),
    mode: StudyMode,
    status: StudyStatus,
    consentText,
    checkins: CheckinConfig,
    taskIds: z.array(TaskId).max(50),
    retentionDays: z.number().int().min(1).nullable(),
  })
  .partial();
export type StudyUpdate = z.infer<typeof StudyUpdate>;

export const StudySummary = Study.pick({
  id: true,
  title: true,
  mode: true,
  status: true,
  joinCode: true,
  updatedAt: true,
  synthetic: true,
}).extend({
  participants: z.number().int().min(0),
  sessions: z.number().int().min(0),
});
export type StudySummary = z.infer<typeof StudySummary>;

export const StudyListResponse = z.object({ studies: z.array(StudySummary) });
export const StudyResponse = z.object({ study: Study });
export const TaskListResponse = z.object({ tasks: z.array(TaskSummary) });

// Joining and sessions (participants)

export const JoinInfo = z.object({
  studyId: Id,
  title: z.string(),
  mode: StudyMode,
  consent: z.object({ version: z.number().int().min(1), text: z.string() }),
  /** Optional signals the participant can agree to (lab mode only). */
  signals: z.array(z.enum(['mouse', 'face'])),
});
export type JoinInfo = z.infer<typeof JoinInfo>;

export const JoinRequest = z.object({
  joinCode: JoinCode,
  consentVersion: z.number().int().min(1),
  choices: ConsentChoices,
});
export type JoinRequest = z.infer<typeof JoinRequest>;

export const JoinResponse = z.object({
  studyId: Id,
  participantId: Id,
  code: ParticipantCode,
  /** Secret for the participant's later requests. Shown once; only its hash is stored. */
  token: z.string().min(32),
});
export type JoinResponse = z.infer<typeof JoinResponse>;

export const StartSessionRequest = z.object({ client: SessionClient });
export type StartSessionRequest = z.infer<typeof StartSessionRequest>;

export const StartSessionResponse = z.object({
  session: Session,
  resumed: z.boolean().describe('True if an active session was continued instead of a new one.'),
  study: z.object({ id: Id, title: z.string(), mode: StudyMode }),
  participantCode: ParticipantCode,
  tasks: z.array(Task),
  checkins: CheckinConfig,
});
export type StartSessionResponse = z.infer<typeof StartSessionResponse>;

export const EndSessionRequest = z.object({ reason: z.enum(['finished', 'left']) });
export type EndSessionRequest = z.infer<typeof EndSessionRequest>;

// Events

export const EventBatch = z.object({
  events: z
    .array(z.unknown())
    .min(1)
    .max(BATCH_MAX_EVENTS * 4),
});

export const EventResult = z.object({
  eventId: z.string().optional(),
  status: z.enum(['accepted', 'duplicate', 'rejected']),
  reason: z
    .enum([
      'invalid',
      'unknown_type',
      'server_only',
      'wrong_session',
      'biometric_not_allowed',
      'no_consent',
    ])
    .optional(),
  details: z.string().optional(),
});
export type EventResult = z.infer<typeof EventResult>;

export const EventBatchResponse = z.object({
  results: z.array(EventResult),
  accepted: z.number().int(),
  duplicates: z.number().int(),
  rejected: z.number().int(),
});
export type EventBatchResponse = z.infer<typeof EventBatchResponse>;

export const TimeResponse = z.object({
  serverTime: z
    .number()
    .describe('Server wall-clock time in ms since 1970, with sub-ms precision.'),
});

// Sessions (researchers)

export const SessionListItem = Session.extend({
  participantCode: ParticipantCode,
  events: z.number().int().min(0),
  tasksSolved: z.number().int().min(0),
  checkinsAnswered: z.number().int().min(0),
  lastEventAt: IsoDateTime.nullable(),
});
export type SessionListItem = z.infer<typeof SessionListItem>;

export const SessionListResponse = z.object({ sessions: z.array(SessionListItem) });

/** Events are typed by the shared schema; the API does not re-validate them on the way out. */
export interface SessionEventsResponse {
  session: SessionListItem;
  events: StoredEvent[];
}
