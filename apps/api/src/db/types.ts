import type {
  AssignmentMethod,
  AuditAction,
  AuditTargetKind,
  CheckinConfig,
  ClientEvent,
  ConsentChoices,
  QuestionnaireItem,
  QuestionnaireWhen,
  ResearcherRole,
  SessionClient,
  Signals,
  StudyMode,
  StudyStatus,
  SupportConfig,
  TaskContent,
} from '@tunnelma/shared';

/** MongoDB documents. Ids are UUIDv7 strings in `_id`; times are Dates (event clientTs stays a string). */

export interface ResearcherDoc {
  _id: string;
  email: string;
  name: string;
  role: ResearcherRole;
  passwordHash: string;
  createdAt: Date;
  disabledAt: Date | null;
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
  status: StudyStatus;
  joinCode: string;
  signals: Signals;
  consentVersions: { version: number; text: string; sha256: string; publishedAt: Date }[];
  checkins: CheckinConfig;
  schedule: ScheduledSessionDoc[];
  assignment: { method: AssignmentMethod; blockSize: number | null };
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
