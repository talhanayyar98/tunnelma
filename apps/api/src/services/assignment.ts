/**
 * Assigning participants to conditions: simple randomisation, or permuted blocks in which every
 * condition appears equally often. Test participants draw from their own blocks, so trial runs
 * never take places in the real ones.
 */
import { randomInt } from 'node:crypto';

import type { AssignmentMethod } from '@tunnelma/shared';

import type { Collections, StudyDoc } from '../db';
import { isDuplicateKey } from '../db';

/** A random integer from 0 up to (not including) `n`. */
export type Random = (n: number) => number;

const cryptoRandom: Random = (n) => randomInt(n);

/** A shuffled copy (Fisher–Yates). */
export function shuffled<T>(items: readonly T[], random: Random = cryptoRandom): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = random(i + 1);
    [copy[i], copy[j]] = [copy[j] as T, copy[i] as T];
  }
  return copy;
}

/** Participants per block: as set, or twice the number of conditions. */
export function blockSizeOf(assignment: StudyDoc['assignment'], conditions: number): number {
  return assignment.blockSize ?? 2 * conditions;
}

/** One block: each condition equally often, in random order. */
export function blockOrder(
  conditionIds: readonly string[],
  size: number,
  random?: Random,
): string[] {
  if (conditionIds.length === 0 || size % conditionIds.length !== 0) {
    throw new Error(
      `A block of ${String(size)} cannot hold ${String(conditionIds.length)} conditions equally.`,
    );
  }
  const order = Array.from({ length: size }, (_, i) => conditionIds[i % conditionIds.length] ?? '');
  return shuffled(order, random);
}

export interface Assigned {
  conditionId: string;
  method: AssignmentMethod;
  block: number | null;
}

/** Takes the next place in the study's blocks: one atomic update, so concurrent joins are safe. */
async function fromBlocks(
  c: Collections,
  study: StudyDoc,
  conditionIds: string[],
  pool: 'real' | 'test',
  random?: Random,
): Promise<Assigned> {
  const size = blockSizeOf(study.assignment, conditionIds.length);
  const last = await c.allocations
    .find({ studyId: study._id, pool })
    .sort({ block: -1 })
    .limit(1)
    .next();
  let block = last?.block ?? 1;
  for (let tries = 0; tries < 1_000; tries += 1) {
    const _id = `${study._id}:${pool}:${String(block)}`;
    const taken = await c.allocations.findOneAndUpdate(
      { _id, $expr: { $lt: ['$next', { $size: '$order' }] } },
      { $inc: { next: 1 } },
      { returnDocument: 'before' },
    );
    const conditionId = taken?.order[taken.next];
    if (conditionId) return { conditionId, method: 'block', block };
    const existing = await c.allocations.findOne({ _id });
    if (existing) {
      // Full: go on to the next block. Not full: another join made it just now; try it again.
      if (existing.next >= existing.order.length) block += 1;
      continue;
    }
    try {
      await c.allocations.insertOne({
        _id,
        studyId: study._id,
        pool,
        block,
        order: blockOrder(conditionIds, size, random),
        next: 0,
      });
    } catch (error) {
      // Another join made this block at the same moment: take a place in theirs.
      if (!isDuplicateKey(error)) throw error;
    }
  }
  throw new Error(`Could not assign a condition in study ${study._id}.`);
}

/**
 * A condition for a participant joining by the study code, or with a code made in advance that
 * has no condition yet. Manual assignment never comes here: its codes carry their condition.
 */
export async function assign(
  c: Collections,
  study: StudyDoc,
  isTest: boolean,
  random?: Random,
): Promise<Assigned> {
  const conditions = await c.conditions
    .find({ studyId: study._id }, { projection: { _id: 1 } })
    .sort({ createdAt: 1, _id: 1 })
    .toArray();
  const ids = conditions.map((condition) => condition._id);
  if (ids.length === 0) throw new Error(`Study ${study._id} has no condition.`);
  if (study.assignment.method === 'block') {
    return fromBlocks(c, study, ids, isTest ? 'test' : 'real', random);
  }
  const pick = random ?? cryptoRandom;
  return { conditionId: ids[pick(ids.length)] ?? ids[0] ?? '', method: 'random', block: null };
}
