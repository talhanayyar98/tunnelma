import type { GroupEventsResponse, GroupListResponse } from '@tunnelma/shared';
import { GroupCode } from '@tunnelma/shared';
import { Router } from 'express';
import type { Response } from 'express';

import type { AppContext } from '../context';
import type { GroupDoc } from '../db';
import { toEvent } from '../db/mappers';
import { HttpError, param } from '../http';
import { requireResearcher, researcherOf } from '../middleware/auth';
import { audit } from '../services/audit';
import { groupItems } from '../services/group-list';
import { groupSummary } from '../services/group-stats';
import { findStudy } from '../services/studies';

/**
 * Researcher views of groups: a study's groups, and one group with its members' summary and
 * events. Members who withdrew stay listed, marked, but their events are left out. Viewing a
 * group is written to the audit log, like viewing a session.
 */
export function groupRoutes(ctx: AppContext): Router {
  const router = Router();
  const viewer = requireResearcher(ctx.c, 'viewer', ctx.now);

  router.get('/studies/:id/groups', viewer, async (req, res) => {
    const study = await findStudy(ctx, param(req.params, 'id'));
    const groups = await ctx.c.groups.find({ studyId: study._id }).sort({ formedAt: 1 }).toArray();
    const body: GroupListResponse = { groups: await groupItems(ctx, groups) };
    res.json(body);
  });

  const sendGroup = async (group: GroupDoc | null, res: Response): Promise<void> => {
    if (!group) throw new HttpError(404, 'not_found', 'No such group.');
    const [item] = await groupItems(ctx, [group]);
    if (!item) throw new Error('Group item missing.');
    const kept = item.members.filter((m) => !m.withdrawn);
    const events = await ctx.c.events
      .find({ sessionId: { $in: kept.map((m) => m.sessionId) } })
      .sort({ serverTs: 1, _id: 1 })
      .toArray();
    await audit(ctx.c, {
      actor: researcherOf(res),
      action: 'group.view',
      studyId: group.studyId,
      target: { kind: 'group', id: group._id, label: group.code },
      at: ctx.now(),
    });
    const body: GroupEventsResponse = {
      group: item,
      summary: groupSummary(
        kept.map((m) => m.participantId),
        events,
        group.endedAt ?? ctx.now(),
      ),
      events: events.map(toEvent),
    };
    res.json(body);
  };

  // The group page's link names a group by the study and its code, such as G001.
  router.get('/studies/:id/groups/:code', viewer, async (req, res) => {
    const study = await findStudy(ctx, param(req.params, 'id'));
    const code = GroupCode.safeParse(param(req.params, 'code'));
    if (!code.success) throw new HttpError(404, 'not_found', 'No such group.');
    await sendGroup(await ctx.c.groups.findOne({ studyId: study._id, code: code.data }), res);
  });

  router.get('/groups/:id', viewer, async (req, res) => {
    await sendGroup(await ctx.c.groups.findOne({ _id: param(req.params, 'id') }), res);
  });

  return router;
}
