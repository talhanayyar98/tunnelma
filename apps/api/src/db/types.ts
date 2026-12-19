import type {
  AssignmentMethod,
  AuditAction,
  AuditTargetKind,
  CheckinConfig,
  ClientEvent,
  CollaborationConfig,
  ConsentChoices,
  EstimationSettings,
  GroupFormation,
  GroupState,
  Grouping,
  HintFallback,
  LlmSettings,
  MemberLabel,
  QuestionnaireItem,
  QuestionnaireWhen,
  ResearcherRole,
  SessionClient,
  Signals,
  SupportRuleKind,
  StudyLanguage,
  StudyMode,
  StudyStatus,
  SupportConfig,
  TaskContent,
} from '@tunnelma/shared';
import type { Binary } from 'mongodb';

/** MongoDB documents. Ids are UUIDv7 strings in `_id`; times are Dates (event clientTs stays a string). */

export interface ResearcherDoc {
  _id: string;
  email: string;
  name: string;
  role: ResearcherRole;
  passwordHash: string;
  createdAt: Date;
  disabledAt: Date | null;
  /** Set with a one-time password: everything but changing it is refused until then. */
  mustChangePassword: boolean;
}

export interface LoginDoc {
  /** SHA-256 of the cookie token, so a database leak does not give working logins. */
  _id: string;
  researcherId: string;
  createdAt: Date;
  expiresAt: Date;
}

export interface StudyDoc {
  _id: string;
  /** Readable name for links; follows the title while a draft, fixed once opened. */
  slug: string;
  title: string;
  description: string;
  mode: StudyMode;
  /** The language participants see; fixed once the study opens. */
  language: StudyLanguage;
  status: StudyStatus;
  joinCode: string;
  signals: Signals;
  consentVersions: { version: number; text: string; sha256: string; publishedAt: Date }[];
  checkins: CheckinConfig;
  schedule: ScheduledSessionDoc[];
  assignment: { method: AssignmentMethod; blockSize: number | null };
  grouping: Grouping;
  llm: LlmSettings | null;
  estimation: EstimationSettings | null;
  retentionDays: number | null;
  openedAt: Date | null;
  closedAt: Date | null;
  dataDeletedAt: Date | null;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
  synthetic: boolean;
}

/** One session of a study's schedule. `tasks` is filled when the study opens. */
export interface ScheduledSessionDoc {
  title: string;
  taskSetId: string | null;
  opensAt: Date | null;
  minGapHours: number | null;
  tasks: { id: string; version: string }[];
}

export interface ConditionDoc {
  _id: string;
  studyId: string;
  name: string;
  support: SupportConfig;
  groupSize: number;
  collaboration: CollaborationConfig;
  createdAt: Date;
  synthetic: boolean;
}

export interface QuestionnaireDoc {
  _id: string;
  studyId: string;
  title: string;
  when: QuestionnaireWhen;
  /** Scheduled sessions it is shown in; null for every session (and always for `end`). */
  sessions: number[] | null;
  order: number;
  /** Every version the study has used; the last is current. */
  versions: {
    version: number;
    instructions: string;
    items: QuestionnaireItem[];
    publishedAt: Date;
  }[];
  createdAt: Date;
  updatedAt: Date;
  synthetic: boolean;
}

export interface ParticipantDoc {
  _id: string;
  studyId: string;
  code: string;
  /** Empty for a code made in advance, until the participant joins and is assigned. */
  conditionId: string | null;
  assignment: { method: AssignmentMethod; block: number | null; at: Date } | null;
  /** SHA-256 of each token the participant holds, one per browser. */
  tokenHashes: string[];
  /** SHA-256 of the personal code (without its hyphen); null if the participant has none. */
  personalCodeHash: string | null;
  isTest: boolean;
  /** Team of codes made together for manual group formation; null otherwise. */
  team: number | null;
  createdAt: Date;
  joinedAt: Date | null;
  withdrawnAt: Date | null;
  dataDeletedAt: Date | null;
  synthetic: boolean;
}

export interface ConsentDoc {
  _id: string;
  studyId: string;
  participantId: string;
  version: number;
  sha256: string;
  choices: ConsentChoices;
  givenAt: Date;
  withdrawnAt: Date | null;
}

export interface SessionDoc {
  _id: string;
  studyId: string;
  participantId: string;
  conditionId: string;
  groupId: string | null;
  /** In group conditions: waiting for the group, in it, or working alone. Null in solo ones. */
  groupState: GroupState | null;
  /** Scheduled session, from 1. */
  index: number;
  attempt: number;
  status: 'active' | 'ended';
  startedAt: Date;
  endedAt: Date | null;
  endReason: 'finished' | 'left' | 'timeout' | 'withdrawn' | null;
  lastSeenAt: Date;
  tasks: { id: string; version: string }[];
  client: SessionClient;
  rejectedEvents: number;
  synthetic: boolean;
}

/** An event as stored: the browser's fields with `eventId` as `_id`, plus the server's fields. */
export type EventDoc = Omit<ClientEvent, 'eventId'> & {
  _id: string;
  serverTs: Date;
  /** Missing on events stored before schema 1.1.0, which all came from browsers. */
  source?: 'client' | 'server';
  synthetic: boolean;
};

export interface CounterDoc {
  _id: string;
  seq: number;
}

/** A task: which version is current, and what only researchers see. */
export interface TaskDoc {
  /** The task id, such as py-loops. */
  _id: string;
  latestVersion: string;
  /** Number of versions saved so far; the next one gets this plus one. */
  revisions: number;
  status: 'active' | 'archived';
  source: 'bundled' | 'dashboard' | 'import';
  /** Reference solution. Never sent to students. */
  solution: string;
  testedVersion: string | null;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** One saved version of a task. Never changed after it is inserted. */
export interface TaskVersionDoc extends Omit<TaskContent, 'id'> {
  /** `<taskId>@<version>`. */
  _id: string;
  taskId: string;
  version: string;
  revision: number;
  createdBy: string | null;
  createdAt: Date;
}

export interface TaskSetDoc {
  _id: string;
  /** Readable name for links, made from the title when the set was created. */
  slug: string;
  title: string;
  description: string;
  taskIds: string[];
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
}

/** A data migration that has run. */
export interface MigrationDoc {
  _id: string;
  appliedAt: Date;
}

export interface AuditDoc {
  _id: string;
  at: Date;
  /** Researcher who acted; null when the system did. */
  actorId: string | null;
  action: AuditAction;
  studyId: string | null;
  target: { kind: AuditTargetKind; id: string; label: string };
  details: string | null;
}

/**
 * One block of block randomisation: the conditions in a shuffled order, handed out in turn.
 * Real and test participants draw from separate blocks.
 */
export interface AllocationDoc {
  /** `<studyId>:<pool>:<block>`. */
  _id: string;
  studyId: string;
  pool: 'real' | 'test';
  block: number;
  order: string[];
  /** Position of the next participant in `order`. */
  next: number;
}

/** A group: members working together on one scheduled session. */
export interface GroupDoc {
  _id: string;
  studyId: string;
  conditionId: string;
  /** G001, G002, … per study. */
  code: string;
  sessionIndex: number;
  formation: GroupFormation;
  team: number | null;
  members: { participantId: string; sessionId: string; label: MemberLabel; joinedAt: Date }[];
  /** Index of the task on screen. */
  position: number;
  /** Tasks a run of the group has solved. */
  solved: string[];
  /** The driver, when the condition has roles. */
  driverId: string | null;
  formedAt: Date;
  endedAt: Date | null;
  synthetic: boolean;
}

/** The shared code of a group: its Yjs document, saved so a restart loses nothing. */
export interface SharedDocDoc {
  /** The group id. */
  _id: string;
  studyId: string;
  /** The document as one Yjs update. */
  state: Binary;
  /** Shared-code version per task: the docVersion of its last code.edit. */
  versions: Record<string, number>;
  updatedAt: Date;
}

/**
 * A hint in an `llm` condition: written by the language model, or a scripted one when that
 * failed. Keyed by the hint id, so one trigger starts one generation, also in a group. The
 * requests themselves are llm.call events in the members' sessions.
 */
export interface GeneratedHintDoc {
  _id: string;
  triggerId: string;
  studyId: string;
  /** The session, or the group, whose hints these are. */
  scopeId: string;
  /** Sessions the hint goes to, with their participants; a member who withdraws is removed. */
  members: { sessionId: string; participantId: string }[];
  taskId: string;
  rule: SupportRuleKind;
  /** The n-th hint given on the task, from 1. */
  hintIndex: number;
  /** When the rule fired: on the scope's time axis, and on the server's clock. */
  at: number;
  triggeredAt: Date;
  status: 'pending' | 'done';
  kind: 'llm' | 'task' | 'template' | 'generic' | null;
  text: string | null;
  fallback: HintFallback | null;
  callIds: string[];
  createdAt: Date;
  doneAt: Date | null;
  synthetic: boolean;
}

/** Use of the language model per study and day: the usage card and the token budget. */
export interface LlmUsageDoc {
  /** `<studyId>:<YYYY-MM-DD>` (UTC). */
  _id: string;
  studyId: string;
  day: string;
  /** Hints asked for, and requests made, for participants. */
  hints: number;
  calls: number;
  /** Requests that failed (no reply, an error) or whose reply failed the check. */
  failedCalls: number;
  /** Hints that fell back to a scripted one, by reason; missing until the first one. */
  fallbacks?: Partial<Record<HintFallback, number>>;
  /** Researchers' trials with "Try a hint". */
  trials: number;
  inputTokens: number;
  outputTokens: number;
}
