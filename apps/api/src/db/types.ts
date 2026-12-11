import type {
  AuditAction,
  AuditTargetKind,
  CheckinConfig,
  ClientEvent,
  ConsentChoices,
  ResearcherRole,
  SessionClient,
  Signals,
  StudyMode,
  StudyStatus,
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
  title: string;
  description: string;
  mode: StudyMode;
  status: StudyStatus;
  joinCode: string;
  signals: Signals;
  consentVersions: { version: number; text: string; sha256: string; publishedAt: Date }[];
  checkins: CheckinConfig;
  taskIds: string[];
  retentionDays: number | null;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
  synthetic: boolean;
}

export interface ConditionDoc {
  _id: string;
  studyId: string;
  name: string;
  support: { type: 'none' | 'scripted' | 'llm' };
  groupSize: number;
  createdAt: Date;
  synthetic: boolean;
}

export interface ParticipantDoc {
  _id: string;
  studyId: string;
  code: string;
  conditionId: string;
  /** SHA-256 of the participant's token. */
  tokenHash: string;
  isTest: boolean;
  createdAt: Date;
  withdrawnAt: Date | null;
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
  index: number;
  status: 'active' | 'ended';
  startedAt: Date;
  endedAt: Date | null;
  endReason: 'finished' | 'left' | 'timeout' | null;
  lastSeenAt: Date;
  tasks: { id: string; version: string }[];
  client: SessionClient;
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
