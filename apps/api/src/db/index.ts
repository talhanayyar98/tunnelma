import type { Collection, Db } from 'mongodb';
import { MongoClient, MongoServerError } from 'mongodb';

import type {
  AllocationDoc,
  AuditDoc,
  ConditionDoc,
  ConsentDoc,
  CounterDoc,
  EventDoc,
  GeneratedHintDoc,
  GroupDoc,
  LlmUsageDoc,
  LoginDoc,
  MigrationDoc,
  ParticipantDoc,
  QuestionnaireDoc,
  ResearcherDoc,
  SessionDoc,
  SharedDocDoc,
  StudyDoc,
  TaskDoc,
  TaskSetDoc,
  TaskVersionDoc,
} from './types';

export type * from './types';

export interface Collections {
  researchers: Collection<ResearcherDoc>;
  logins: Collection<LoginDoc>;
  studies: Collection<StudyDoc>;
  conditions: Collection<ConditionDoc>;
  questionnaires: Collection<QuestionnaireDoc>;
  participants: Collection<ParticipantDoc>;
  consents: Collection<ConsentDoc>;
  sessions: Collection<SessionDoc>;
  events: Collection<EventDoc>;
  counters: Collection<CounterDoc>;
  tasks: Collection<TaskDoc>;
  taskVersions: Collection<TaskVersionDoc>;
  taskSets: Collection<TaskSetDoc>;
  audit: Collection<AuditDoc>;
  migrations: Collection<MigrationDoc>;
  allocations: Collection<AllocationDoc>;
  groups: Collection<GroupDoc>;
  groupDocs: Collection<SharedDocDoc>;
  generatedHints: Collection<GeneratedHintDoc>;
  llmUsage: Collection<LlmUsageDoc>;
}

export interface Database {
  db: Db;
  collections: Collections;
  /** True if MongoDB answered a ping in time. */
  ping(): Promise<boolean>;
  close(): Promise<void>;
}

/**
 * Creates the MongoDB client. The driver connects on the first operation and reconnects by
 * itself, so the API starts even while MongoDB is still starting; `/api/health` reports it.
 * `dbName` overrides the database in the URI (tests use their own).
 */
export function createDatabase(uri: string, dbName?: string): Database {
  const client = new MongoClient(uri, { appName: 'tunnelma-api', serverSelectionTimeoutMS: 3000 });
  const db = client.db(dbName);
  return {
    db,
    collections: collectionsOf(db),
    async ping() {
      try {
        await db.command({ ping: 1 });
        return true;
      } catch {
        return false;
      }
    },
    close: () => client.close(),
  };
}

export function collectionsOf(db: Db): Collections {
  return {
    researchers: db.collection('researchers'),
    logins: db.collection('logins'),
    studies: db.collection('studies'),
    conditions: db.collection('conditions'),
    questionnaires: db.collection('questionnaires'),
    participants: db.collection('participants'),
    consents: db.collection('consents'),
    sessions: db.collection('sessions'),
    events: db.collection('events'),
    counters: db.collection('counters'),
    tasks: db.collection('tasks'),
    taskVersions: db.collection('taskVersions'),
    taskSets: db.collection('taskSets'),
    audit: db.collection('audit'),
    migrations: db.collection('migrations'),
    allocations: db.collection('allocations'),
    groups: db.collection('groups'),
    groupDocs: db.collection('groupDocs'),
    generatedHints: db.collection('generatedHints'),
    llmUsage: db.collection('llmUsage'),
  };
}

/**
 * Matches the string `value`, for fields with a partial index on their string values (tokens,
 * personal codes, slugs). MongoDB uses such an index only when the query says the value is a
 * string: `{ field: value }` alone reads the whole collection.
 */
export function stringValue(value: string): { $eq: string; $type: 'string' } {
  return { $eq: value, $type: 'string' };
}

/** True for MongoDB's duplicate-key error (a unique index refused the write). */
export function isDuplicateKey(error: unknown): boolean {
  return error instanceof MongoServerError && error.code === 11000;
}

/** Creates the indexes the API relies on. Safe to run on every start. */
export async function ensureIndexes(c: Collections): Promise<void> {
  await Promise.all([
    c.researchers.createIndex({ email: 1 }, { unique: true }, undefined),
    c.logins.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }, undefined),
    c.studies.createIndex({ joinCode: 1 }, { unique: true }, undefined),
    // Partial, so documents that never had a slug (such as in tests) do not clash.
    c.studies.createIndex(
      { slug: 1 },
      { unique: true, partialFilterExpression: { slug: { $type: 'string' } } },
      undefined,
    ),
    c.taskSets.createIndex(
      { slug: 1 },
      { unique: true, partialFilterExpression: { slug: { $type: 'string' } } },
      undefined,
    ),
    c.conditions.createIndex({ studyId: 1 }),
    c.questionnaires.createIndex({ studyId: 1, order: 1 }),
    // Codes made in advance hold no token and may have no personal code: those are left out.
    c.participants.createIndex(
      { tokenHashes: 1 },
      { unique: true, partialFilterExpression: { tokenHashes: { $type: 'string' } } },
      undefined,
    ),
    c.participants.createIndex(
      { personalCodeHash: 1 },
      { unique: true, partialFilterExpression: { personalCodeHash: { $type: 'string' } } },
      undefined,
    ),
    c.participants.createIndex({ studyId: 1, code: 1 }, { unique: true }, undefined),
    c.consents.createIndex({ participantId: 1 }),
    c.consents.createIndex({ studyId: 1 }),
    c.sessions.createIndex({ participantId: 1, status: 1 }),
    c.sessions.createIndex({ participantId: 1, index: 1 }),
    c.sessions.createIndex({ studyId: 1, startedAt: -1 }),
    c.sessions.createIndex({ status: 1, lastSeenAt: 1 }),
    c.events.createIndex({ sessionId: 1, clientMono: 1 }),
    c.events.createIndex({ studyId: 1, sessionId: 1, clientMono: 1 }),
    c.events.createIndex({ studyId: 1, type: 1, sessionId: 1, clientMono: 1 }),
    c.taskVersions.createIndex({ taskId: 1, revision: 1 }),
    c.audit.createIndex({ studyId: 1, _id: -1 }),
    c.allocations.createIndex({ studyId: 1, pool: 1, block: -1 }),
    c.groups.createIndex({ studyId: 1, code: 1 }, { unique: true }, undefined),
    c.groups.createIndex({ 'members.participantId': 1 }),
    c.groupDocs.createIndex({ studyId: 1 }),
    c.sessions.createIndex({ groupId: 1 }),
    c.generatedHints.createIndex({ scopeId: 1, taskId: 1, createdAt: 1 }),
    c.generatedHints.createIndex({ studyId: 1 }),
    c.generatedHints.createIndex({ 'members.participantId': 1 }),
    c.llmUsage.createIndex({ studyId: 1, day: 1 }),
  ]);
}
