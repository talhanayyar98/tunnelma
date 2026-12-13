/** Groups as researchers see them: members with their codes and sessions, and progress. */
import type { GroupListItem } from '@tunnelma/shared';

import type { AppContext } from '../context';
import type { GroupDoc } from '../db';
import { toGroup } from '../db/mappers';

export async function groupItems(ctx: AppContext, groups: GroupDoc[]): Promise<GroupListItem[]> {
  if (groups.length === 0) return [];
  const sessionIds = groups.flatMap((g) => g.members.map((m) => m.sessionId));
  const participantIds = groups.flatMap((g) => g.members.map((m) => m.participantId));
  const [sessions, participants, conditions] = await Promise.all([
    ctx.c.sessions
      .find(
        { _id: { $in: sessionIds } },
        { projection: { index: 1, attempt: 1, status: 1, endReason: 1, tasks: 1, startedAt: 1 } },
      )
      .toArray(),
    ctx.c.participants
      .find({ _id: { $in: participantIds } }, { projection: { code: 1, withdrawnAt: 1 } })
      .toArray(),
    ctx.c.conditions
      .find(
        { _id: { $in: [...new Set(groups.map((g) => g.conditionId))] } },
        { projection: { name: 1 } },
      )
      .toArray(),
  ]);
  const sessionOf = new Map(sessions.map((s) => [s._id, s]));
  const participantOf = new Map(participants.map((p) => [p._id, p]));
  const conditionName = new Map(conditions.map((c) => [c._id, c.name]));
  return groups.map((g) => {
    const { members: _members, ...group } = toGroup(g);
    const first = sessionOf.get(g.members[0]?.sessionId ?? '');
    return {
      ...group,
      conditionName: conditionName.get(g.conditionId) ?? '?',
      members: g.members.map((m) => {
        const session = sessionOf.get(m.sessionId);
        const participant = participantOf.get(m.participantId);
        return {
          participantId: m.participantId,
          participantCode: participant?.code ?? 'P000',
          sessionId: m.sessionId,
          index: session?.index ?? g.sessionIndex,
          attempt: session?.attempt ?? 1,
          label: m.label,
          joinedAt: m.joinedAt.toISOString(),
          startedAt: (session?.startedAt ?? m.joinedAt).toISOString(),
          withdrawn: Boolean(participant?.withdrawnAt),
          sessionStatus: session?.status ?? 'ended',
          endReason: session?.endReason ?? null,
        };
      }),
      tasks: first?.tasks.length ?? 0,
      tasksSolved: g.solved.length,
      status: g.endedAt ? 'ended' : 'active',
    };
  });
}
