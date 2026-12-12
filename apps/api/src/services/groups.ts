/**
 * Groups: forming one from the waiting room, and ending it once every member's session has
 * ended. Each member keeps their own session; the sessions share the group's id (ADR 0014).
 */
import { CODE_LIMIT, MEMBER_LABELS, newId } from '@tunnelma/shared';
import { Binary } from 'mongodb';
import * as Y from 'yjs';

import type { Collections, EventDoc, GroupDoc, SessionDoc } from '../db';
import type { MemberSession } from '../live/events';
import { memberEvent } from '../live/events';
import { versionKey, versionsByKey } from './tasks';

/** Name of a task's text in the group's Yjs document. */
export function taskTextName(taskId: string): string {
  return `task:${taskId}`;
}

export function memberSessionOf(session: SessionDoc): MemberSession {
  return {
    participantId: session.participantId,
    sessionId: session._id,
    studyId: session.studyId,
    startedAt: session.startedAt,
    synthetic: session.synthetic,
  };
}

async function nextGroupCode(c: Collections, studyId: string): Promise<string> {
  const counter = await c.counters.findOneAndUpdate(
    { _id: `groups:${studyId}` },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after' },
  );
  return `G${String(counter?.seq ?? 1).padStart(3, '0')}`;
}

/** A snapshot of a task's shared code in each member's session, when the task opens. */
export function openSnapshots(
  members: readonly MemberSession[],
  groupId: string,
  taskId: string,
  code: string,
  docVersion: number,
  now: Date,
): EventDoc[] {
  if (code.length > CODE_LIMIT) return [];
  return members.map((member) =>
    memberEvent(
      member,
      groupId,
      'code.snapshot',
      { taskId, docVersion, reason: 'open', code },
      now,
    ),
  );
}

/**
 * Forms a group of waiting sessions, earliest first. Returns null, changing nothing, if any of
 * them has stopped waiting meanwhile (ended, or started alone).
 */
export async function formGroup(
  c: Collections,
  sessionIds: readonly string[],
  now: Date,
): Promise<GroupDoc | null> {
  const found = await c.sessions.find({ _id: { $in: [...sessionIds] } }).toArray();
  const sessions = sessionIds.flatMap((id) => found.filter((s) => s._id === id));
  const first = sessions[0];
  if (!first || sessions.length !== sessionIds.length) return null;
  const [study, condition, participants] = await Promise.all([
    c.studies.findOne({ _id: first.studyId }),
    c.conditions.findOne({ _id: first.conditionId }),
    c.participants.find({ _id: { $in: sessions.map((s) => s.participantId) } }).toArray(),
  ]);
  if (!study || !condition) return null;

  const groupId = newId(now.getTime());
  // Claim the sessions; if one was not waiting any more, give the others back.
  const claimed: string[] = [];
  for (const session of sessions) {
    const result = await c.sessions.updateOne(
      { _id: session._id, status: 'active', groupState: 'waiting' },
      { $set: { groupId, groupState: 'grouped', lastSeenAt: now } },
    );
    if (result.modifiedCount === 1) {
      claimed.push(session._id);
    } else {
      await c.sessions.updateMany(
        { _id: { $in: claimed } },
        { $set: { groupId: null, groupState: 'waiting' } },
      );
      return null;
    }
  }

  const group: GroupDoc = {
    _id: groupId,
    studyId: study._id,
    conditionId: condition._id,
    code: await nextGroupCode(c, study._id),
    sessionIndex: first.index,
    formation: study.grouping.method,
    team: participants.find((p) => p._id === first.participantId)?.team ?? null,
    members: sessions.map((s, i) => ({
      participantId: s.participantId,
      sessionId: s._id,
      label: MEMBER_LABELS[i] ?? MEMBER_LABELS[0],
      joinedAt: now,
    })),
    position: 0,
    solved: [],
    driverId: condition.collaboration.roleSwap.on ? first.participantId : null,
    formedAt: now,
    endedAt: null,
    synthetic: study.synthetic,
  };
  await c.groups.insertOne(group);

  // The server puts in the starter code, so no browser can put it in twice.
  const versions = await versionsByKey(c, first.tasks);
  const doc = new Y.Doc();
  for (const task of first.tasks) {
    const starter = versions.get(versionKey(task.id, task.version))?.starterCode ?? '';
    doc.getText(taskTextName(task.id)).insert(0, starter);
  }
  await c.groupDocs.insertOne({
    _id: groupId,
    studyId: study._id,
    state: new Binary(Y.encodeStateAsUpdate(doc)),
    versions: {},
    updatedAt: now,
  });

  const members = sessions.map(memberSessionOf);
  const firstTask = first.tasks[0];
  const events = [
    ...sessions.map((s) =>
      memberEvent(
        memberSessionOf(s),
        groupId,
        'group.formed',
        {
          groupCode: group.code,
          formation: group.formation,
          members: group.members.map((m) => ({ participantId: m.participantId, label: m.label })),
          waitedMs: Math.max(0, now.getTime() - s.startedAt.getTime()),
        },
        now,
      ),
    ),
    ...(firstTask
      ? openSnapshots(
          members,
          groupId,
          firstTask.id,
          doc.getText(taskTextName(firstTask.id)).toJSON(),
          0,
          now,
        )
      : []),
  ];
  await c.events.insertMany(events);
  doc.destroy();
  return group;
}

/**
 * Ends groups whose members' sessions have all ended, at the last end. Returns how many it ended.
 * The live connection does this at once; the sweep catches sessions that timed out.
 */
export async function endFinishedGroups(
  c: Collections,
  filter: { _id?: string } = {},
): Promise<number> {
  const open = await c.groups.find({ ...filter, endedAt: null }).toArray();
  let ended = 0;
  for (const group of open) {
    const sessions = await c.sessions
      .find({ _id: { $in: group.members.map((m) => m.sessionId) } })
      .toArray();
    if (sessions.some((s) => s.status === 'active')) continue;
    const last = Math.max(...sessions.map((s) => (s.endedAt ?? s.lastSeenAt).getTime()));
    const result = await c.groups.updateOne(
      { _id: group._id, endedAt: null },
      { $set: { endedAt: new Date(Number.isFinite(last) ? last : Date.now()) } },
    );
    ended += result.modifiedCount;
  }
  return ended;
}
