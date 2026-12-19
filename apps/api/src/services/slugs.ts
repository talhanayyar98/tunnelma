import type { Slug } from '@tunnelma/shared';
import { freeSlug, Id, slugFrom } from '@tunnelma/shared';

import type { Collections } from '../db';
import { stringValue } from '../db';

/**
 * A slug for `title` that no one has yet: the title's slug, or the first free numbered one.
 * `takenLike` lists the slugs in use that match the pattern. Two saves at the same moment can
 * still pick the same slug; the unique index then refuses the second.
 */
async function availableSlug(
  title: string,
  fallback: Slug,
  takenLike: (pattern: RegExp) => Promise<string[]>,
): Promise<Slug> {
  const base = slugFrom(title, fallback);
  return freeSlug(base, new Set(await takenLike(new RegExp(`^${base}(?:-\\d+)?$`))));
}

/** A free slug for a study; `self` is the study being renamed, whose own slug does not count. */
export function studySlug(c: Collections, title: string, self?: string): Promise<Slug> {
  return availableSlug(title, 'study', (slug) =>
    c.studies.distinct('slug', self ? { slug, _id: { $ne: self } } : { slug }),
  );
}

export function taskSetSlug(c: Collections, title: string): Promise<Slug> {
  return availableSlug(title, 'task-set', (slug) => c.taskSets.distinct('slug', { slug }));
}

/** How to find a document named in a link: by id, or else by slug (a slug never reads as an id). */
export function byRef(ref: string): { _id: string } | { slug: { $eq: string; $type: 'string' } } {
  return Id.safeParse(ref).success ? { _id: ref } : { slug: stringValue(ref) };
}

/** Gives every study and task set without a slug one, oldest first (migration 2026-12-003). */
export async function addMissingSlugs(c: Collections): Promise<void> {
  const studies = await c.studies
    .find({ slug: { $exists: false } }, { projection: { title: 1 } })
    .sort({ createdAt: 1 })
    .toArray();
  for (const study of studies) {
    const slug = await studySlug(c, study.title);
    await c.studies.updateOne({ _id: study._id }, { $set: { slug } });
  }
  const sets = await c.taskSets
    .find({ slug: { $exists: false } }, { projection: { title: 1 } })
    .sort({ createdAt: 1 })
    .toArray();
  for (const set of sets) {
    const slug = await taskSetSlug(c, set.title);
    await c.taskSets.updateOne({ _id: set._id }, { $set: { slug } });
  }
}
