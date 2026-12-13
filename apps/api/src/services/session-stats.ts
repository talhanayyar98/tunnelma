import type { SessionListItem } from '@tunnelma/shared';

import type { AppContext } from '../context';
import type { SessionDoc } from '../db';
import { toSession } from '../db/mappers';

interface Stats {
  _id: string;
  events: number;
  lastEventAt: Date | null;
  checkinsAnswered: number;
  solved: string[];
}

/** Sessions with their participant and group codes and simple counts from their events. */
export async function sessionsWithStats(
  ctx: AppContext,
  sessions: SessionDoc[],
): Promise<SessionListItem[]> {
  const ids = sessions.map((s) => s._id);
  const groupIds = [...new Set(sessions.flatMap((s) => (s.groupId ? [s.groupId] : [])))];
  const [stats, participants, groups] = await Promise.all([
    ctx.c.events
      .aggregate<Stats>([
        { $match: { sessionId: { $in: ids } } },
        {
          $group: {
            _id: '$sessionId',
            events: { $sum: 1 },
            lastEventAt: { $max: '$serverTs' },
            checkinsAnswered: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ['$type', 'checkin.response'] },
                      { $eq: ['$payload.outcome', 'answered'] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            solved: {
              $addToSet: {
                $cond: [
                  {
                    $and: [
                      { $eq: ['$type', 'test.result'] },
                      { $gt: ['$payload.total', 0] },
                      { $eq: ['$payload.passed', '$payload.total'] },
                    ],
                  },
                  '$payload.taskId',
                  '$$REMOVE',
                ],
              },
            },
          },
        },
      ])
      .toArray(),
    ctx.c.participants
      .find({ _id: { $in: sessions.map((s) => s.participantId) } }, { projection: { code: 1 } })
      .toArray(),
    groupIds.length === 0
      ? []
      : ctx.c.groups
          .find({ _id: { $in: groupIds } }, { projection: { code: 1, solved: 1 } })
          .toArray(),
  ]);
  const groupOf = new Map(groups.map((g) => [g._id, g]));
  const statsById = new Map(stats.map((s) => [s._id, s]));
  const codes = new Map(participants.map((p) => [p._id, p.code]));
  return sessions.map((session) => {
    const s = statsById.get(session._id);
    // A group member's own events hold only the runs they started.
    const group = session.groupId ? groupOf.get(session.groupId) : undefined;
    return {
      ...toSession(session),
      participantCode: codes.get(session.participantId) ?? 'P000',
      groupCode: group?.code ?? null,
      events: s?.events ?? 0,
      tasksSolved: group ? group.solved.length : (s?.solved.length ?? 0),
      checkinsAnswered: s?.checkinsAnswered ?? 0,
      lastEventAt: s?.lastEventAt ? s.lastEventAt.toISOString() : null,
    };
  });
}
