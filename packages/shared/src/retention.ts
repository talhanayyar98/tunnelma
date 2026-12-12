import type { StudyStatus } from './entities';

const DAY_MS = 24 * 3_600_000;

/** Researchers are warned this many days before a closed study's data is deleted. */
export const RETENTION_WARNING_DAYS = 14;

/**
 * When a closed study's participant data is deleted: `retentionDays` after it closed. Null if the
 * study is not closed, keeps its data without limit, or has had its data deleted already.
 */
export function retentionEnd(study: {
  status: StudyStatus;
  closedAt: Date | string | null;
  retentionDays: number | null;
  dataDeletedAt: Date | string | null;
}): Date | null {
  if (study.status !== 'closed' || study.closedAt === null || study.retentionDays === null) {
    return null;
  }
  if (study.dataDeletedAt !== null) return null;
  return new Date(new Date(study.closedAt).getTime() + study.retentionDays * DAY_MS);
}
