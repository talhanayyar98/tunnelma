/**
 * The audit log: who changed, viewed or exported what, and when. Entries are only ever added;
 * deleting research data never deletes its audit entries.
 */
import type { AuditAction, AuditEntry, AuditTargetKind } from '@tunnelma/shared';
import { newId } from '@tunnelma/shared';
import type { Filter } from 'mongodb';

import type { AuditDoc, Collections, ResearcherDoc } from '../db';

export interface AuditInput {
  /** Null when the system acted, such as a scheduled deletion. */
  actor: Pick<ResearcherDoc, '_id'> | null;
  action: AuditAction;
  studyId?: string | null;
  target: { kind: AuditTargetKind; id: string; label: string };
  details?: string | null;
  at: Date;
}

export async function audit(c: Collections, input: AuditInput): Promise<void> {
  await c.audit.insertOne({
    _id: newId(input.at.getTime()),
    at: input.at,
    actorId: input.actor?._id ?? null,
    action: input.action,
    studyId: input.studyId ?? null,
    target: input.target,
    details: input.details ?? null,
  });
}

/** The newest entries first, with the researchers' names. */
export async function auditEntries(
  c: Collections,
  filter: { studyId?: string | undefined; before?: string | undefined },
  limit = 500,
): Promise<AuditEntry[]> {
  const query: Filter<AuditDoc> = {
    ...(filter.studyId && { studyId: filter.studyId }),
    // Ids are UUIDv7, so they sort as the entries were made.
    ...(filter.before && { _id: { $lt: filter.before } }),
  };
  const docs = await c.audit.find(query).sort({ _id: -1 }).limit(limit).toArray();
  const actorIds = [...new Set(docs.flatMap((d) => (d.actorId ? [d.actorId] : [])))];
  const researchers = await c.researchers.find({ _id: { $in: actorIds } }).toArray();
  const byId = new Map(researchers.map((r) => [r._id, r]));
  return docs.map((doc) => {
    const researcher = doc.actorId ? byId.get(doc.actorId) : undefined;
    return {
      id: doc._id,
      at: doc.at.toISOString(),
      actor: doc.actorId
        ? {
            id: doc.actorId,
            name: researcher?.name ?? 'Removed account',
            email: researcher?.email ?? '',
          }
        : null,
      action: doc.action,
      studyId: doc.studyId,
      target: doc.target,
      details: doc.details,
    };
  });
}
