import type { SessionEventsResponse, SessionListResponse } from '@tunnelma/shared';
import { Router } from 'express';
import type { z } from 'zod';

import type { AppContext } from '../context';
import { toEvent } from '../db/mappers';
import { exportFileName, writeStudyExport } from '../export/study-export';
import { HttpError, param } from '../http';
import { requireResearcher, researcherOf } from '../middleware/auth';
import { sessionsWithStats } from '../services/session-stats';
import { findStudy } from '../services/studies';

/** Researcher views of collected data: session lists, one session's events, and the export. */
export function researchRoutes(ctx: AppContext): Router {
  const router = Router();
  const viewer = requireResearcher(ctx.c, 'viewer', ctx.now);
  const researcher = requireResearcher(ctx.c, 'researcher', ctx.now);

  router.get('/studies/:id/sessions', viewer, async (req, res) => {
    const study = await findStudy(ctx, param(req.params, 'id'));
    const sessions = await ctx.c.sessions
      .find({ studyId: study._id })
      .sort({ startedAt: -1 })
      .toArray();
    const body: z.infer<typeof SessionListResponse> = {
      sessions: await sessionsWithStats(ctx, sessions),
    };
    res.json(body);
  });

  router.get('/sessions/:id/events', viewer, async (req, res) => {
    const session = await ctx.c.sessions.findOne({ _id: param(req.params, 'id') });
    if (!session) throw new HttpError(404, 'not_found', 'No such session.');
    const [item] = await sessionsWithStats(ctx, [session]);
    const events = await ctx.c.events
      .find({ sessionId: session._id })
      .sort({ clientMono: 1 })
      .toArray();
    if (!item) throw new Error('Session stats missing.');
    const body: SessionEventsResponse = { session: item, events: events.map(toEvent) };
    res.json(body);
  });

  // Viewers can look at data but not take it away.
  router.get('/studies/:id/export', researcher, async (req, res) => {
    const study = await findStudy(ctx, param(req.params, 'id'));
    res.set({
      'content-type': 'application/zip',
      'content-disposition': `attachment; filename="${exportFileName(study, ctx.now())}"`,
    });
    try {
      await writeStudyExport(ctx, study, researcherOf(res), res);
      res.end();
    } catch (error) {
      // Headers are already sent; cut the download so it cannot be mistaken for a full export.
      console.error('[api] export failed:', error);
      res.destroy(error instanceof Error ? error : undefined);
    }
  });

  return router;
}
