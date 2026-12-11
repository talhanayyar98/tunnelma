import type { Collection, Db } from 'mongodb';
import { MongoClient } from 'mongodb';

import type {
  ConditionDoc,
  ConsentDoc,
  CounterDoc,
  EventDoc,
  LoginDoc,
  ParticipantDoc,
  ResearcherDoc,
  SessionDoc,
  StudyDoc,
} from './types';

export type * from './types';

export interface Collections {
  researchers: Collection<ResearcherDoc>;
  logins: Collection<LoginDoc>;
  studies: Collection<StudyDoc>;
  conditions: Collection<ConditionDoc>;
  participants: Collection<ParticipantDoc>;
  consents: Collection<ConsentDoc>;
  sessions: Collection<SessionDoc>;
  events: Collection<EventDoc>;
  counters: Collection<CounterDoc>;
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
    participants: db.collection('participants'),
    consents: db.collection('consents'),
    sessions: db.collection('sessions'),
    events: db.collection('events'),
    counters: db.collection('counters'),
  };
}

/** Creates the indexes the API relies on. Safe to run on every start. */
export async function ensureIndexes(c: Collections): Promise<void> {
  await Promise.all([
    c.researchers.createIndex({ email: 1 }, { unique: true }, undefined),
    c.logins.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }, undefined),
    c.studies.createIndex({ joinCode: 1 }, { unique: true }, undefined),
    c.conditions.createIndex({ studyId: 1 }),
    c.participants.createIndex({ tokenHash: 1 }, { unique: true }, undefined),
    c.participants.createIndex({ studyId: 1, code: 1 }, { unique: true }, undefined),
    c.consents.createIndex({ participantId: 1 }),
    c.consents.createIndex({ studyId: 1 }),
    c.sessions.createIndex({ participantId: 1, status: 1 }),
    c.sessions.createIndex({ studyId: 1, startedAt: -1 }),
    c.sessions.createIndex({ status: 1, lastSeenAt: 1 }),
    c.events.createIndex({ sessionId: 1, clientMono: 1 }),
    c.events.createIndex({ studyId: 1, sessionId: 1, clientMono: 1 }),
    c.events.createIndex({ studyId: 1, type: 1, sessionId: 1, clientMono: 1 }),
  ]);
}
