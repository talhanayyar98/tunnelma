/**
 * Withdrawal and deletion. A withdrawn participant's data leaves exports and views at once and
 * is deleted by the next sweep; their participant row and consent record stay as a tombstone, so
 * the study keeps a true count of who joined and who withdrew. A group's shared code stays while
 * any member has not withdrawn, as it is also their work; once every member has, the sweep deletes
 * the group and its shared code. When a closed study's retention period ends, the sweep deletes
 * all its participant data, groups included, and keeps its settings and audit log.
 */
import { retentionEnd } from '@tunnelma/shared';

import type { Collections, ParticipantDoc, ResearcherDoc } from '../db';
import { HttpError } from '../http';
import { audit } from './audit';

/** How often the sweep runs, and so the longest a withdrawn participant's data waits. */
export const SWEEP_INTERVAL_MS = 10 * 60_000;

/**
 * Withdraws a participant: on their own request (`by` null) or a researcher's. Their active
 * session ends, and their token is refused with 410 from now on.
 */
export async function withdraw(
  c: Collections,
  participant: ParticipantDoc,
  by: ResearcherDoc | null,
  now: Date,
): Promise<Date> {
  if (participant.withdrawnAt) return participant.withdrawnAt;
  const updated = await c.participants.findOneAndUpdate(
    { _id: participant._id, withdrawnAt: null },
    { $set: { withdrawnAt: now } },
    { returnDocument: 'after' },
  );
  // Withdrawn at the same moment by another request: theirs counts.
  if (!updated) {
    const current = await c.participants.findOne({ _id: participant._id });
    return current?.withdrawnAt ?? now;
  }
  await Promise.all([
    c.consents.updateMany(
      { participantId: participant._id, withdrawnAt: null },
      { $set: { withdrawnAt: now } },
    ),
    c.sessions.updateMany(
      { participantId: participant._id, status: 'active' },
      { $set: { status: 'ended', endedAt: now, endReason: 'withdrawn', lastSeenAt: now } },
    ),
  ]);
  await audit(c, {
    actor: by,
    action: 'participant.withdraw',
    studyId: participant.studyId,
    target: { kind: 'participant', id: participant._id, label: participant.code },
    details: by ? 'on the participant’s behalf' : 'by the participant',
    at: now,
  });
  return now;
}

/** A researcher withdraws a participant of a study, confirming with the participant's code. */
export async function withdrawByResearcher(
  c: Collections,
  participantId: string,
  code: string,
  by: ResearcherDoc,
  now: Date,
): Promise<Date> {
  const participant = await c.participants.findOne({ _id: participantId });
  if (!participant) throw new HttpError(404, 'not_found', 'No such participant.');
  if (participant.code !== code) {
    throw new HttpError(400, 'code_mismatch', `Type ${participant.code} to confirm.`);
  }
  if (participant.withdrawnAt) {
    throw new HttpError(409, 'already_withdrawn', `${participant.code} has already withdrawn.`);
  }
  return withdraw(c, participant, by, now);
}

/** Deletes the data of participants who withdrew. Returns how many participants it covered. */
export async function deleteWithdrawnData(c: Collections, now: Date): Promise<number> {
  const withdrawn = await c.participants
    .find({ withdrawnAt: { $ne: null }, dataDeletedAt: null })
    .toArray();
  for (const p of withdrawn) {
    const [events, sessions] = await Promise.all([
      c.events.deleteMany({ participantId: p._id }),
      c.sessions.deleteMany({ participantId: p._id }),
    ]);
    const groups = await deleteGroupsAllWithdrew(c, p._id);
    // A group's generated hints stay for the other members, like the code they wrote together.
    await c.generatedHints.updateMany(
      { 'members.participantId': p._id },
      { $pull: { members: { participantId: p._id } } },
    );
    await c.generatedHints.deleteMany({ members: { $size: 0 } });
    await c.participants.updateOne({ _id: p._id }, { $set: { dataDeletedAt: now } });
    await audit(c, {
      actor: null,
      action: 'participant.data_deleted',
      studyId: p.studyId,
      target: { kind: 'participant', id: p._id, label: p.code },
      details:
        `withdrawn; ${String(events.deletedCount)} events and ${String(sessions.deletedCount)} sessions deleted` +
        (groups.length > 0
          ? `; every member of ${groups.join(', ')} has withdrawn, so the group and its shared code were deleted`
          : ''),
      at: now,
    });
  }
  return withdrawn.length;
}

/** Deletes a participant's groups, with their shared code, once every member has withdrawn. */
async function deleteGroupsAllWithdrew(c: Collections, participantId: string): Promise<string[]> {
  const groups = await c.groups.find({ 'members.participantId': participantId }).toArray();
  const deleted: string[] = [];
  for (const group of groups) {
    const staying = await c.participants.countDocuments({
      _id: { $in: group.members.map((m) => m.participantId) },
      withdrawnAt: null,
    });
    if (staying > 0) continue;
    await Promise.all([
      c.groups.deleteOne({ _id: group._id }),
      c.groupDocs.deleteOne({ _id: group._id }),
    ]);
    deleted.push(group.code);
  }
  return deleted;
}

/** Deletes the participant data of closed studies whose retention period has ended. */
export async function deleteExpiredStudies(c: Collections, now: Date): Promise<number> {
  const closed = await c.studies
    .find({ status: 'closed', retentionDays: { $ne: null }, dataDeletedAt: null })
    .toArray();
  const expired = closed.filter((s) => {
    const ends = retentionEnd(s);
    return ends !== null && ends <= now;
  });
  for (const study of expired) {
    const scope = { studyId: study._id };
    const [events, sessions, participants] = await Promise.all([
      c.events.deleteMany(scope),
      c.sessions.deleteMany(scope),
      c.participants.deleteMany(scope),
      c.consents.deleteMany(scope),
      c.allocations.deleteMany(scope),
      c.groups.deleteMany(scope),
      c.groupDocs.deleteMany(scope),
      c.generatedHints.deleteMany(scope),
      c.counters.deleteMany({
        _id: {
          $in: [
            `participants:${study._id}`,
            `participants:${study._id}:test`,
            `groups:${study._id}`,
          ],
        },
      }),
    ]);
    await c.studies.updateOne({ _id: study._id }, { $set: { dataDeletedAt: now } });
    await audit(c, {
      actor: null,
      action: 'study.data_deleted',
      studyId: study._id,
      target: { kind: 'study', id: study._id, label: study.title },
      details: `retention of ${String(study.retentionDays)} days ended; ${String(participants.deletedCount)} participants, ${String(sessions.deletedCount)} sessions and ${String(events.deletedCount)} events deleted`,
      at: now,
    });
  }
  return expired.length;
}

/** One run of the deletion sweep. */
export async function sweepData(
  c: Collections,
  now: Date,
): Promise<{ participants: number; studies: number }> {
  return {
    participants: await deleteWithdrawnData(c, now),
    studies: await deleteExpiredStudies(c, now),
  };
}
