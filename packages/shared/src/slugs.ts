import { Id } from './ids';
import type { Slug } from './ids';

/** Longest slug made from a title. Slug allows 64, which leaves room for a suffix such as `-12`. */
export const SLUG_BASE_MAX = 48;

/**
 * A readable name for links, made from a title: "Emotions in Pair Programming!" gives
 * `emotions-in-pair-programming`. Accents are dropped (ä becomes a) and anything else that is not
 * a letter or a digit separates words. A long title is cut after a whole word. A title with no
 * letters or digits gives `fallback`.
 */
export function slugFrom(title: string, fallback: Slug): Slug {
  const words = title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 0);
  let slug = '';
  for (const word of words) {
    const longer = slug ? `${slug}-${word}` : word;
    if (longer.length > SLUG_BASE_MAX) break;
    slug = longer;
  }
  if (!slug) slug = words[0]?.slice(0, SLUG_BASE_MAX) ?? '';
  if (!slug) return fallback;
  // Links take a slug that reads as an id for the id.
  return Id.safeParse(slug).success ? `${fallback}-${slug}` : slug;
}

/** `base` if no one has it yet, otherwise the first free one of `base-2`, `base-3`, … */
export function freeSlug(base: Slug, taken: ReadonlySet<string>): Slug {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const slug = `${base}-${String(n)}`;
    if (!taken.has(slug)) return slug;
  }
}

export interface SessionRefParts {
  participantCode: string;
  index: number;
  attempt: number;
}

/**
 * A session in links: the participant code and the number of the scheduled session, such as
 * `P001-1`. A later attempt at the same session adds the attempt, such as `P001-1-a2`.
 */
export function sessionRef(session: SessionRefParts): string {
  const ref = `${session.participantCode}-${String(session.index)}`;
  return session.attempt > 1 ? `${ref}-a${String(session.attempt)}` : ref;
}

/** The parts of a session's link name, or null if it is not one. Case does not matter. */
export function parseSessionRef(ref: string): SessionRefParts | null {
  const match = /^([PT]\d{3,6})-(\d{1,4})(?:-a(\d{1,4}))?$/i.exec(ref);
  const [, code, index, attempt] = match ?? [];
  if (!code || !index) return null;
  const parts = { participantCode: code.toUpperCase(), index: Number(index), attempt: 1 };
  if (attempt) parts.attempt = Number(attempt);
  return parts.index >= 1 && parts.attempt >= 1 ? parts : null;
}
