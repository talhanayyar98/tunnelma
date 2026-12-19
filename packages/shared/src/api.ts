/** Request and response bodies of the API, shared by the web app and the API. */
import { z } from 'zod';

import { CheckinConfig } from './checkins';
import {
  Assignment,
  Condition,
  ConsentChoices,
  JoinCode,
  Participant,
  ParticipantCode,
  PersonalCode,
  PersonalCodeInput,
  Researcher,
  ResearcherRole,
  Session,
  SessionClient,
  SessionEndReason,
  SessionStatus,
  Signals,
  Study,
  StudyMode,
  StudyStatus,
} from './entities';
import type { StoredEvent } from './events';
import {
  CollaborationConfig,
  Group,
  GroupCode,
  GROUP_SIZE_MAX,
  Grouping,
  MemberLabel,
} from './groups';
import { HintShownPayload } from './events';
import { Id, IsoDateTime, Slug } from './ids';
import { StudyLanguage } from './language';
import { BATCH_MAX_EVENTS } from './limits';
import { LlmProviderId, LlmSettings } from './llm';
import { EstimationSettings } from './ml';
import { Questionnaire, QuestionnaireAnswer, QuestionnaireForm } from './questionnaires';
import { ScheduleInput } from './schedule';
import { SupportConfig } from './support';
import { Task, TaskId, TaskVersion } from './tasks';

// Researcher authentication

export const LoginRequest = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(200),
});
export type LoginRequest = z.infer<typeof LoginRequest>;

export const MeResponse = z.object({ researcher: Researcher });
export type MeResponse = z.infer<typeof MeResponse>;

/** Length is what makes a password hard to guess; there are no other rules (ADR 0020). */
export const MIN_PASSWORD_LENGTH = 12;

export const ChangePasswordRequest = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z
    .string()
    .min(MIN_PASSWORD_LENGTH, `Use at least ${String(MIN_PASSWORD_LENGTH)} characters.`)
    .max(200),
});
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequest>;

// Accounts (admins)

export const ResearcherListResponse = z.object({ researchers: z.array(Researcher) });
export type ResearcherListResponse = z.infer<typeof ResearcherListResponse>;

export const CreateResearcherRequest = z.object({
  email: z.email().max(254),
  name: z.string().trim().min(1).max(100),
  role: ResearcherRole,
});
export type CreateResearcherRequest = z.infer<typeof CreateResearcherRequest>;

/** Any of: a new role, deactivating or reactivating, a password reset. */
export const UpdateResearcherRequest = z
  .object({
    role: ResearcherRole.optional(),
    disabled: z.boolean().optional(),
    resetPassword: z.literal(true).optional(),
  })
  .refine((u) => Object.values(u).some((v) => v !== undefined), 'Nothing to change.');
export type UpdateResearcherRequest = z.infer<typeof UpdateResearcherRequest>;

/** An account, with the one-time password just made for it: shown once, never stored. */
export const ResearcherAccountResponse = z.object({
  researcher: Researcher,
  oneTimePassword: z.string().nullable(),
});
export type ResearcherAccountResponse = z.infer<typeof ResearcherAccountResponse>;

// Studies (researchers)

const consentText = z.string().trim().min(1).max(20_000);

/** A new study has one session; the schedule tab adds more. */
export const DEFAULT_SCHEDULE = [
  { title: 'Session 1', taskSetId: null, opensAt: null, minGapHours: null },
] as const;

/** The title of a new scheduled session, which participants see, in the study's language. */
export function sessionTitle(index: number, language: StudyLanguage): string {
  return `${language === 'fi' ? 'Istunto' : 'Session'} ${String(index)}`;
}

export const StudyCreate = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(5_000).default(''),
  mode: StudyMode,
  language: StudyLanguage.default('en'),
  consentText,
  checkins: CheckinConfig.optional(),
  schedule: ScheduleInput.optional(),
  assignment: Assignment.optional(),
  grouping: Grouping.optional(),
  signals: Signals.optional(),
  llm: LlmSettings.nullable().optional(),
  estimation: EstimationSettings.nullable().optional(),
  retentionDays: z.number().int().min(1).nullable().default(null),
});
export type StudyCreate = z.input<typeof StudyCreate>;

export const StudyUpdate = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().max(5_000),
    mode: StudyMode,
    language: StudyLanguage,
    status: StudyStatus,
    consentText,
    checkins: CheckinConfig,
    schedule: ScheduleInput,
    assignment: Assignment,
    grouping: Grouping,
    signals: Signals,
    llm: LlmSettings.nullable(),
    estimation: EstimationSettings.nullable(),
    retentionDays: z.number().int().min(1).nullable(),
  })
  .partial();
export type StudyUpdate = z.infer<typeof StudyUpdate>;

/** Answer of `POST /studies/:id/task-versions`: the tasks that moved to a newer version. */
export const TaskVersionsResponse = z.object({
  study: Study,
  changed: z.array(
    z.object({
      session: z.number().int().min(1),
      taskId: TaskId,
      from: TaskVersion,
      to: TaskVersion,
    }),
  ),
});
export type TaskVersionsResponse = z.infer<typeof TaskVersionsResponse>;

// Conditions (researchers)

const conditionName = z.string().trim().min(1).max(100);
const conditionFields = {
  name: conditionName,
  support: SupportConfig,
  groupSize: z.number().int().min(1).max(GROUP_SIZE_MAX),
  collaboration: CollaborationConfig,
};

/** Group size and collaboration default to solo work. */
export const ConditionInput = z.object({
  ...conditionFields,
  groupSize: conditionFields.groupSize.default(1),
  collaboration: CollaborationConfig.optional(),
});
export type ConditionInput = z.input<typeof ConditionInput>;

/** After the study opens, only the name can change. */
export const ConditionUpdate = z.object(conditionFields).partial();
export type ConditionUpdate = z.infer<typeof ConditionUpdate>;

export const ConditionListResponse = z.object({ conditions: z.array(Condition) });
export type ConditionListResponse = z.infer<typeof ConditionListResponse>;
export const ConditionResponse = z.object({ condition: Condition });
export type ConditionResponse = z.infer<typeof ConditionResponse>;

// Participants (researchers)

export const ParticipantListItem = Participant.extend({
  sessionsDone: z.number().int().min(0).describe('Scheduled sessions completed.'),
  consentVersion: z.number().int().min(1).nullable(),
});
export type ParticipantListItem = z.infer<typeof ParticipantListItem>;

export const ParticipantListResponse = z.object({ participants: z.array(ParticipantListItem) });
export type ParticipantListResponse = z.infer<typeof ParticipantListResponse>;

/** Body of `POST /participants/:id/withdraw`: the researcher types the participant's code. */
export const WithdrawParticipantRequest = z.object({ code: ParticipantCode });
export type WithdrawParticipantRequest = z.infer<typeof WithdrawParticipantRequest>;

/** Answer of both withdraw requests. The data is deleted by the next sweep. */
export const WithdrawResponse = z.object({ withdrawnAt: IsoDateTime });
export type WithdrawResponse = z.infer<typeof WithdrawResponse>;

/** Body of `POST /studies/:id/participants`: personal codes made in advance. */
export const CreateParticipantsRequest = z
  .object({
    /** Participants, or teams when `teamSize` is set. */
    count: z.number().int().min(1).max(200),
    isTest: z.boolean(),
    /** The condition, with manual assignment; otherwise empty, and assigned at first join. */
    conditionId: Id.nullable().default(null),
    /** Members per team, for manual group formation; empty for codes without a team. */
    teamSize: z.number().int().min(2).max(GROUP_SIZE_MAX).nullable().default(null),
  })
  .refine((r) => r.count * (r.teamSize ?? 1) <= 200, {
    error: 'At most 200 codes at a time.',
    path: ['count'],
  });
export type CreateParticipantsRequest = z.input<typeof CreateParticipantsRequest>;

export const CreateParticipantsResponse = z.object({
  participants: z.array(
    z.object({
      id: Id,
      code: ParticipantCode,
      personalCode: PersonalCode,
      conditionId: Id.nullable(),
      isTest: z.boolean(),
      team: z.number().int().min(1).nullable(),
    }),
  ),
});
export type CreateParticipantsResponse = z.infer<typeof CreateParticipantsResponse>;

export const StudySummary = Study.pick({
  id: true,
  slug: true,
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
export type StudyListResponse = z.infer<typeof StudyListResponse>;
export const StudyResponse = z.object({ study: Study });
export type StudyResponse = z.infer<typeof StudyResponse>;

// Joining and sessions (participants)

export const JoinInfo = z.object({
  studyId: Id,
  /** For the participant's links, such as /study/intro-python-2027. */
  studySlug: Slug,
  title: z.string(),
  mode: StudyMode,
  /** The language the participant's pages use from here on. */
  language: StudyLanguage,
  consent: z.object({ version: z.number().int().min(1), text: z.string() }),
  /** Optional signals the participant can agree to (lab mode only). */
  signals: z.array(z.enum(['mouse', 'face'])),
  /** Sessions in the study's schedule. */
  sessions: z.number().int().min(1),
  /** Some conditions work in groups: the consent screen adds what group work records. */
  groupWork: z.boolean(),
  /** Some conditions give generated hints: the provider, which the consent screen names. */
  generatedHints: LlmProviderId.nullable(),
});
export type JoinInfo = z.infer<typeof JoinInfo>;

const consentAnswer = {
  consentVersion: z.number().int().min(1),
  choices: ConsentChoices,
};

/** Joining with the study code, or with a personal code made in advance. */
export const JoinRequest = z.union([
  z.object({ joinCode: JoinCode, ...consentAnswer }),
  z.object({ personalCode: PersonalCodeInput, ...consentAnswer }),
]);
export type JoinRequest = z.input<typeof JoinRequest>;

export const JoinResponse = z.object({
  studyId: Id,
  studySlug: Slug,
  participantId: Id,
  code: ParticipantCode,
  /** The study's language, which this browser keeps with the participant. */
  language: StudyLanguage,
  /** Secret for the participant's later requests in this browser; only its hash is stored. */
  token: z.string().min(32),
  /** The code to come back with, shown once. Empty when the participant joined with it. */
  personalCode: PersonalCode.nullable(),
});
export type JoinResponse = z.infer<typeof JoinResponse>;

/** Body of `POST /participants/login`: coming back with a personal code. */
export const PersonalLoginRequest = z.object({ personalCode: PersonalCodeInput });
export type PersonalLoginRequest = z.input<typeof PersonalLoginRequest>;

export const PersonalLoginResponse = z.discriminatedUnion('status', [
  /** The participant has joined before: a token for this browser. */
  JoinResponse.omit({ personalCode: true }).extend({ status: z.literal('joined') }),
  /** A code made in advance and not used yet: the participant gives consent first. */
  z.object({ status: z.literal('consent_needed'), join: JoinInfo }),
]);
export type PersonalLoginResponse = z.infer<typeof PersonalLoginResponse>;

export const ScheduledSessionState = z
  .enum(['done', 'active', 'open', 'waiting', 'later'])
  .describe(
    'done: completed. active: started and not ended. open: can start now. waiting: next, but not open yet. later: after the next one.',
  );
export type ScheduledSessionState = z.infer<typeof ScheduledSessionState>;

/** Answer of `GET /participants/me`: where the participant is in the study's schedule. */
export const ProgressResponse = z.object({
  study: z.object({
    id: Id,
    title: z.string(),
    mode: StudyMode,
    language: StudyLanguage,
    status: StudyStatus,
  }),
  participantCode: ParticipantCode,
  isTest: z.boolean(),
  sessions: z.array(
    z.object({
      index: z.number().int().min(1),
      title: z.string(),
      tasks: z.number().int().min(0),
      state: ScheduledSessionState,
      /** When a waiting session opens; empty if it is not waiting for a time. */
      opensAt: IsoDateTime.nullable(),
    }),
  ),
  /**
   * Questionnaires after the last session that are not answered yet: they come before the next
   * session. Empty if there are none.
   */
  pending: z
    .object({
      sessionId: Id,
      sessionIndex: z.number().int().min(1),
      questionnaires: z.array(QuestionnaireForm).min(1),
    })
    .nullable(),
});
export type ProgressResponse = z.infer<typeof ProgressResponse>;

export const StartSessionRequest = z.object({ client: SessionClient });
export type StartSessionRequest = z.infer<typeof StartSessionRequest>;

export const StartSessionResponse = z.object({
  session: Session,
  resumed: z.boolean().describe('True if an active session was continued instead of a new one.'),
  study: z.object({ id: Id, title: z.string(), mode: StudyMode, language: StudyLanguage }),
  /** The scheduled session: its title, and how many sessions the study has. */
  scheduled: z.object({ title: z.string(), count: z.number().int().min(1) }),
  participantCode: ParticipantCode,
  tasks: z.array(Task),
  checkins: CheckinConfig,
  /** Members per group in the participant's condition: 1 for solo work. */
  groupSize: z.number().int().min(1).max(GROUP_SIZE_MAX),
  /** Questionnaires to answer before the tasks, leaving out those already answered. */
  questionnaires: z.array(QuestionnaireForm),
  /** The participant's condition gives generated hints: the provider that writes them. */
  generatedHints: LlmProviderId.nullable(),
  /**
   * The signals this session records: those a lab study enables and the participant agreed to.
   * All false in course mode.
   */
  signals: Signals,
});
export type StartSessionResponse = z.infer<typeof StartSessionResponse>;

export const EndSessionRequest = z.object({ reason: z.enum(['finished', 'left']) });
export type EndSessionRequest = z.infer<typeof EndSessionRequest>;

/** Body of `POST /sessions/:id/support`, sent every few seconds while the tasks are on screen. */
export const SupportPollRequest = z.object({
  sessionMs: z.number().min(0).describe('Session time now, as clientMono.'),
});
export type SupportPollRequest = z.infer<typeof SupportPollRequest>;

/**
 * Hints given for the task on screen and not shown yet. Every condition polls the same way; in a
 * condition without support the list is always empty.
 */
export const SupportPollResponse = z.object({ hints: z.array(HintShownPayload) });
export type SupportPollResponse = z.infer<typeof SupportPollResponse>;

// Questionnaires

export const QuestionnaireListResponse = z.object({ questionnaires: z.array(Questionnaire) });
export type QuestionnaireListResponse = z.infer<typeof QuestionnaireListResponse>;
export const QuestionnaireResponse = z.object({ questionnaire: Questionnaire });
export type QuestionnaireResponse = z.infer<typeof QuestionnaireResponse>;

/** Body of `POST /sessions/:id/questionnaires`: one questionnaire's answers. */
export const QuestionnaireSubmitRequest = z.object({
  questionnaireId: Id,
  version: z.number().int().min(1),
  answers: z.array(QuestionnaireAnswer).max(100),
  durationMs: z
    .number()
    .min(0)
    .max(24 * 3_600_000),
});
export type QuestionnaireSubmitRequest = z.infer<typeof QuestionnaireSubmitRequest>;

export const QuestionnaireSubmitResponse = z.object({
  stored: z.boolean().describe('False if this questionnaire was already answered in the session.'),
});
export type QuestionnaireSubmitResponse = z.infer<typeof QuestionnaireSubmitResponse>;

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
  /** The group's code, such as G001, for sessions worked in a group. */
  groupCode: GroupCode.nullable(),
  events: z.number().int().min(0),
  /** In a group: the tasks the group solved, whoever ran the code. */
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

// Groups (researchers)

/** A member of a group as researchers see it. */
export const GroupMemberItem = z.object({
  participantId: Id,
  participantCode: ParticipantCode,
  sessionId: Id,
  /** Scheduled session and attempt, for the session's link. */
  index: z.number().int().min(1),
  attempt: z.number().int().min(1),
  label: MemberLabel,
  joinedAt: IsoDateTime,
  /** When the member's session started: its events' clientMono counts from here. */
  startedAt: IsoDateTime,
  /** The member withdrew: their events are left out. */
  withdrawn: z.boolean(),
  sessionStatus: SessionStatus,
  endReason: SessionEndReason.nullable(),
});
export type GroupMemberItem = z.infer<typeof GroupMemberItem>;

export const GroupListItem = Group.omit({ members: true }).extend({
  conditionName: z.string(),
  members: z.array(GroupMemberItem),
  /** Tasks of the scheduled session, and how many the group solved. */
  tasks: z.number().int().min(0),
  tasksSolved: z.number().int().min(0),
  status: z.enum(['active', 'ended']),
});
export type GroupListItem = z.infer<typeof GroupListItem>;

export const GroupListResponse = z.object({ groups: z.array(GroupListItem) });
export type GroupListResponse = z.infer<typeof GroupListResponse>;

const share = z.number().min(0).max(1).nullable();

/** What one member did in the group, and their share of the group's total. */
export const MemberSummary = z.object({
  participantId: Id,
  charsTyped: z.number().int().min(0),
  charsDeleted: z.number().int().min(0),
  runs: z.number().int().min(0),
  failedRuns: z.number().int().min(0),
  chatMessages: z.number().int().min(0),
  driverMinutes: z.number().min(0),
  promptsShown: z.number().int().min(0),
  /** Shares of the group's totals; empty where the group's total is 0. */
  shares: z.object({
    typed: share,
    deleted: share,
    runs: share,
    failedRuns: share,
    chatMessages: share,
    driver: share,
  }),
});
export type MemberSummary = z.infer<typeof MemberSummary>;

/** Answer of `GET /studies/:id/groups/:code`: the group, its members' summary and events. */
export interface GroupEventsResponse {
  group: GroupListItem;
  /** Members whose data is kept, in joining order. */
  summary: MemberSummary[];
  /** Every kept member's events, in server time order. */
  events: StoredEvent[];
}
