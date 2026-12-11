import type { JoinInfo, JoinResponse, StartSessionResponse } from '@tunnelma/shared';
import { EndSessionRequest, EventBatch, JoinRequest, StartSessionRequest } from '@tunnelma/shared';
import { Router } from 'express';

import type { AppContext } from '../context';
import { toSession } from '../db/mappers';
import { param, parse } from '../http';
import { participantOf, requireParticipant } from '../middleware/auth';
import { ingest } from '../services/ingest';
import { findActiveStudyByCode, join, joinInfo } from '../services/participants';
import { endSession, startSession } from '../services/sessions';

export function participantRoutes(ctx: AppContext, sessionTimeoutMinutes: number): Router {
  const router = Router();
  const participant = requireParticipant(ctx.c);

  router.get('/join/:code', async (req, res) => {
    const body: JoinInfo = joinInfo(await findActiveStudyByCode(ctx, param(req.params, 'code')));
    res.json(body);
  });

  router.post('/participants', async (req, res) => {
    const body: JoinResponse = await join(ctx, parse(JoinRequest, req.body));
    res.status(201).json(body);
  });

  router.post('/sessions', participant, async (req, res) => {
    const { client } = parse(StartSessionRequest, req.body);
    const body: StartSessionResponse = await startSession(
      ctx,
      participantOf(res),
      client,
      sessionTimeoutMinutes,
    );
    res.status(body.resumed ? 200 : 201).json(body);
  });

  router.post('/sessions/:id/end', participant, async (req, res) => {
    const { reason } = parse(EndSessionRequest, req.body);
    const session = await endSession(ctx, participantOf(res), param(req.params, 'id'), reason);
    res.json({ session: toSession(session) });
  });

  router.post('/events', participant, async (req, res) => {
    const { events } = parse(EventBatch, req.body);
    res.json(await ingest(ctx, participantOf(res), events));
  });

  return router;
}
