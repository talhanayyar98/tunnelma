import { randomUUID } from 'node:crypto';

import { DEFAULT_COLLABORATION, DEFAULT_SUPPORT, newId } from '@tunnelma/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { Database, StudyDoc } from '../db';
import { createDatabase, ensureIndexes } from '../db';
import { assign, blockOrder, blockSizeOf, shuffled } from './assignment';

const MONGODB_URI = process.env.MONGODB_TEST_URI ?? 'mongodb://127.0.0.1:27018';
let database: Database;

beforeAll(async () => {
  database = createDatabase(MONGODB_URI, `tunnelma_test_${randomUUID().slice(0, 8)}`);
  await ensureIndexes(database.collections);
});
afterAll(async () => {
  await database.db.dropDatabase();
  await database.close();
});

/** A study with the given conditions, stored, as far as assignment looks at it. */
async function studyWith(
  names: string[],
  assignment: StudyDoc['assignment'],
): Promise<{ study: StudyDoc; ids: string[] }> {
  const study = { _id: newId(), assignment } as StudyDoc;
  const ids = names.map(() => newId());
  await database.collections.conditions.insertMany(
    ids.map((id, i) => ({
      _id: id,
      studyId: study._id,
      name: names[i] ?? '',
      support: DEFAULT_SUPPORT,
      groupSize: 1,
      collaboration: DEFAULT_COLLABORATION,
      createdAt: new Date(Date.UTC(2026, 11, 1, 0, i)),
      synthetic: false,
    })),
  );
  return { study, ids };
}

const count = (values: string[], value: string): number => values.filter((v) => v === value).length;

describe('blocks', () => {
  it('hold each condition equally often', () => {
    const order = blockOrder(['a', 'b', 'c'], 6);
    expect(order).toHaveLength(6);
    for (const id of ['a', 'b', 'c']) expect(count(order, id)).toBe(2);
    expect(() => blockOrder(['a', 'b'], 3)).toThrow();
  });

  it('are twice the number of conditions unless set', () => {
    expect(blockSizeOf({ method: 'block', blockSize: null }, 3)).toBe(6);
    expect(blockSizeOf({ method: 'block', blockSize: 8 }, 2)).toBe(8);
  });

  it('are shuffled with every order possible', () => {
    // A fake random source that always picks the last place gives the list unchanged.
    expect(shuffled([1, 2, 3], (n) => n - 1)).toEqual([1, 2, 3]);
    expect(shuffled([1, 2, 3], () => 0)).toEqual([2, 3, 1]);
  });
});

describe('assign', () => {
  it('keeps every block balanced when many join at once', async () => {
    const { study, ids } = await studyWith(['none', 'hints'], { method: 'block', blockSize: 4 });
    const results = await Promise.all(
      Array.from({ length: 40 }, () => assign(database.collections, study, false)),
    );
    const blocks = new Map<number, string[]>();
    for (const r of results) {
      expect(r.method).toBe('block');
      blocks.set(r.block ?? 0, [...(blocks.get(r.block ?? 0) ?? []), r.conditionId]);
    }
    expect([...blocks.keys()].sort((a, b) => a - b)).toEqual(
      Array.from({ length: 10 }, (_, i) => i + 1),
    );
    for (const members of blocks.values()) {
      expect(members).toHaveLength(4);
      for (const id of ids) expect(count(members, id)).toBe(2);
    }
  });

  it('keeps test participants in their own blocks', async () => {
    const { study } = await studyWith(['a', 'b'], { method: 'block', blockSize: null });
    await assign(database.collections, study, true);
    await assign(database.collections, study, false);
    const allocations = await database.collections.allocations
      .find({ studyId: study._id })
      .sort({ pool: 1 })
      .toArray();
    expect(allocations.map((a) => [a.pool, a.block, a.next])).toEqual([
      ['real', 1, 1],
      ['test', 1, 1],
    ]);
  });

  it('draws at random with simple randomisation', async () => {
    const { study, ids } = await studyWith(['a', 'b'], { method: 'random', blockSize: null });
    expect(await assign(database.collections, study, false, () => 1)).toEqual({
      conditionId: ids[1],
      method: 'random',
      block: null,
    });
  });
});
