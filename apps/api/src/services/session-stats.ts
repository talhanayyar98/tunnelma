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

/** Sessions with their participant code and simple counts from their events. */
export async function sessionsWithStats(
  ctx: AppContext,
  sessions: SessionDoc[],
): Promise<SessionListItem[]> {
  const ids = sessions.map((s) => s._id);
  const [stats, participants] = await Promise.all([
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
  ]);
  const statsById = new Map(stats.map((s) => [s._id, s]));
  const codes = new Map(participants.map((p) => [p._id, p.code]));
  return sessions.map((session) => {
    const s = statsById.get(session._id);
    return {
      ...toSession(session),
      participantCode: codes.get(session.participantId) ?? 'P000',
      events: s?.events ?? 0,
      tasksSolved: s?.solved.length ?? 0,
      checkinsAnswered: s?.checkinsAnswered ?? 0,
      lastEventAt: s?.lastEventAt ? s.lastEventAt.toISOString() : null,
    };
  });
}
