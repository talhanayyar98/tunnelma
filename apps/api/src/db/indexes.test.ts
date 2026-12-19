import { randomUUID } from 'node:crypto';

import { loadTasks } from '@tunnelma/tasks';
import type { Document } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { byRef } from '../services/slugs';
import type { Database } from './index';
import { createDatabase, stringValue } from './index';
import { prepareDatabase } from './migrations';

const MONGODB_URI = process.env.MONGODB_TEST_URI ?? 'mongodb://127.0.0.1:27018';
let database: Database;

beforeAll(async () => {
  database = createDatabase(MONGODB_URI, `tunnelma_test_${randomUUID().slice(0, 8)}`);
  await prepareDatabase(database.collections, loadTasks());
});

afterAll(async () => {
  await database.db.dropDatabase();
  await database.close();
});

/** The index the query planner picks for `filter`, or the stage it uses instead. */
async function plan(collection: string, filter: Document): Promise<string> {
  const explained = await database.db.collection(collection).find(filter).limit(1).explain();
  let stage = (explained.queryPlanner as { winningPlan: Document }).winningPlan;
  while (stage.inputStage) stage = stage.inputStage as Document;
  return String(stage.indexName ?? stage.stage);
}

// Partial indexes on string values serve only queries that say the value is a string; a plain
// equality reads the whole collection, on every participant request.
describe('lookups by token, personal code and slug', () => {
  it('use their indexes', async () => {
    expect(await plan('participants', { tokenHashes: stringValue('a'.repeat(64)) })).toBe(
      'tokenHashes_1',
    );
    expect(await plan('participants', { personalCodeHash: stringValue('b'.repeat(64)) })).toBe(
      'personalCodeHash_1',
    );
    expect(await plan('studies', byRef('intro-python'))).toBe('slug_1');
    expect(await plan('taskSets', byRef('week-1'))).toBe('slug_1');
  });

  it('would not without the string condition', async () => {
    expect(await plan('participants', { tokenHashes: 'a'.repeat(64) })).toBe('COLLSCAN');
  });
});
