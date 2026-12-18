import type {
  AuditResponse,
  LiveResponse,
  QualityResponse,
  SessionEventsResponse,
  SessionListResponse,
} from '@tunnelma/shared';
import { Id, parseSessionRef } from '@tunnelma/shared';
import { Router } from 'express';
import type { Response } from 'express';
import { z } from 'zod';

import type { AppContext } from '../context';
import type { SessionDoc } from '../db';
import { toEvent } from '../db/mappers';
import { exportFileName, writeStudyExport } from '../export/study-export';
import { HttpError, param, parse } from '../http';
import { LIMITS } from '../limits';
import { requireResearcher, researcherOf } from '../middleware/auth';
import { audit, auditEntries } from '../services/audit';
import { liveSessions, studyQuality } from '../services/quality';
import { limitRequests } from '../services/rate-limit';
import { sessionsWithStats } from '../services/session-stats';
import { findStudy } from '../services/studies';

const AuditQuery = z.object({
  studyId: Id.optional(),
  before: Id.optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

/** Participants who withdrew: their data is left out at once, before the sweep deletes it. */
async function withdrawnIds(ctx: AppContext, studyId: string): Promise<string[]> {
  return ctx.c.participants.distinct('_id', { studyId, withdrawnAt: { $ne: null } });
}

/**
 * Researcher views of collected data: session lists, one session's events, the export, and the
 * activity log. Viewing a session and exporting are themselves logged.
 */
export function researchRoutes(ctx: AppContext): Router {
  const router = Router();
  const viewer = requireResearcher(ctx.c, 'viewer', ctx.now);
  const researcher = requireResearcher(ctx.c, 'researcher', ctx.now);
  // An export reads every event of a study.
  const exports = limitRequests(LIMITS.exports, (res) => researcherOf(res)._id, ctx.now);

  router.get('/studies/:id/sessions', viewer, async (req, res) => {
    const study = await findStudy(ctx, param(req.params, 'id'));
    const withdrawn = await withdrawnIds(ctx, study._id);
    const sessions = await ctx.c.sessions
      .find({ studyId: study._id, participantId: { $nin: withdrawn } })
      .sort({ startedAt: -1 })
      .toArray();
    const body: z.infer<typeof SessionListResponse> = {
      sessions: await sessionsWithStats(ctx, sessions),
    };
    res.json(body);
  });

  router.get('/studies/:id/quality', viewer, async (req, res) => {
    const study = await findStudy(ctx, param(req.params, 'id'));
    const [sessions, live] = await Promise.all([
      studyQuality(ctx, study),
      liveSessions(ctx, study),
    ]);
    const body: QualityResponse = { sessions, live };
    res.json(body);
  });

  router.get('/studies/:id/live', viewer, async (req, res) => {
    const study = await findStudy(ctx, param(req.params, 'id'));
    const body: LiveResponse = { live: await liveSessions(ctx, study) };
    res.json(body);
  });

  /** A session's events, unless its participant withdrew. Looking is written to the audit log. */
  const sendEvents = async (session: SessionDoc | null, res: Response): Promise<void> => {
    if (!session) throw new HttpError(404, 'not_found', 'No such session.');
    const participant = await ctx.c.participants.findOne(
      { _id: session.participantId },
      { projection: { withdrawnAt: 1 } },
    );
    if (participant?.withdrawnAt) {
      throw new HttpError(
        410,
        'withdrawn',
        'The participant withdrew; this data is being deleted.',
      );
    }
    const [item] = await sessionsWithStats(ctx, [session]);
    const events = await ctx.c.events
      .find({ sessionId: session._id })
      .sort({ clientMono: 1 })
      .toArray();
    if (!item) throw new Error('Session stats missing.');
    await audit(ctx.c, {
      actor: researcherOf(res),
      action: 'session.view',
      studyId: session.studyId,
      target: {
        kind: 'session',
        id: session._id,
        label: `${item.participantCode}, session ${String(session.index)}`,
      },
      at: ctx.now(),
    });
    const body: SessionEventsResponse = { session: item, events: events.map(toEvent) };
    res.json(body);
  };

  router.get('/sessions/:id/events', viewer, async (req, res) => {
    await sendEvents(await ctx.c.sessions.findOne({ _id: param(req.params, 'id') }), res);
  });

  // The session page's link names a session as the study's P001-1, or P001-1-a2 for a retry.
  router.get('/studies/:id/sessions/:ref/events', viewer, async (req, res) => {
    const studyId = param(req.params, 'id');
    const ref = parseSessionRef(param(req.params, 'ref'));
    if (!ref) throw new HttpError(404, 'not_found', 'No such session.');
    const participant = await ctx.c.participants.findOne(
      { studyId, code: ref.participantCode },
      { projection: { _id: 1 } },
    );
    const session = participant
      ? await ctx.c.sessions.findOne({
          studyId,
          participantId: participant._id,
          index: ref.index,
          attempt: ref.attempt,
        })
      : null;
    await sendEvents(session, res);
  });

  // Viewers can look at data but not take it away.
  router.get('/studies/:id/export', researcher, exports, async (req, res) => {
    const study = await findStudy(ctx, param(req.params, 'id'));
    const by = researcherOf(res);
    await audit(ctx.c, {
      actor: by,
      action: 'study.export',
      studyId: study._id,
      target: { kind: 'study', id: study._id, label: study.title },
      at: ctx.now(),
    });
    res.set({
      'content-type': 'application/zip',
      'content-disposition': `attachment; filename="${exportFileName(study, ctx.now())}"`,
    });
    try {
      await writeStudyExport(ctx, study, by, res);
      res.end();
    } catch (error) {
      // Headers are already sent; cut the download so it cannot be mistaken for a full export.
      ctx.log.error('export failed', error);
      res.destroy(error instanceof Error ? error : undefined);
    }
  });

  // Researchers see a study's activity; only admins see the whole log.
  router.get('/audit', viewer, async (req, res) => {
    const query = parse(AuditQuery, req.query);
    if (query.studyId) await findStudy(ctx, query.studyId);
    else if (researcherOf(res).role !== 'admin') {
      throw new HttpError(403, 'forbidden', 'Only admins can see the whole activity log.');
    }
    const entries = await auditEntries(ctx.c, query, query.limit + 1);
    const page = entries.slice(0, query.limit);
    const body: AuditResponse = {
      entries: page,
      next: entries.length > query.limit ? (page.at(-1)?.id ?? null) : null,
    };
    res.json(body);
  });

  return router;
}
