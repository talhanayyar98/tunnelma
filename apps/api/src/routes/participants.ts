import type {
  JoinInfo,
  JoinResponse,
  PersonalLoginResponse,
  ProgressResponse,
  StartSessionResponse,
  SupportPollResponse,
  WithdrawResponse,
} from '@tunnelma/shared';
import {
  EndSessionRequest,
  EventBatch,
  JoinRequest,
  PersonalLoginRequest,
  StartSessionRequest,
  SupportPollRequest,
} from '@tunnelma/shared';
import type { Request } from 'express';
import { Router } from 'express';

import type { AppContext } from '../context';
import { toSession } from '../db/mappers';
import { HttpError, param, parse } from '../http';
import { participantOf, requireParticipant } from '../middleware/auth';
import { ingest } from '../services/ingest';
import {
  findActiveStudyByCode,
  join,
  joinInfo,
  login,
  participantProgress,
} from '../services/participants';
import { FailureLimiter } from '../services/rate-limit';
import { endSession, startSession } from '../services/sessions';
import { pollSupport } from '../services/support/engine';
import { withdraw } from '../services/withdrawal';

/**
 * Wrong personal codes per address before a pause. A class behind one address mistypes now and
 * then, so the limit is high; with about 40 bits per code, guessing stays hopeless.
 */
const MAX_CODE_FAILURES = 30;
const CODE_FAILURE_WINDOW_MS = 15 * 60_000;

export function participantRoutes(ctx: AppContext, sessionTimeoutMinutes: number): Router {
  const router = Router();
  const participant = requireParticipant(ctx.c);
  const limiter = new FailureLimiter(MAX_CODE_FAILURES, CODE_FAILURE_WINDOW_MS);

  /** Runs a step that checks a personal code, counting unknown codes against the address. */
  const withCodeLimit = async <T>(req: Request, step: () => Promise<T>): Promise<T> => {
    const key = req.ip ?? '';
    const now = ctx.now().getTime();
    if (limiter.isBlocked(key, now)) {
      throw new HttpError(429, 'too_many_attempts', 'Too many wrong codes. Try again later.');
    }
    try {
      return await step();
    } catch (error) {
      if (error instanceof HttpError && error.code === 'unknown_code') limiter.fail(key, now);
      throw error;
    }
  };

  router.get('/join/:code', async (req, res) => {
    const study = await findActiveStudyByCode(ctx, param(req.params, 'code'));
    const body: JoinInfo = await joinInfo(ctx, study);
    res.json(body);
  });

  router.post('/participants', async (req, res) => {
    const input = parse(JoinRequest, req.body);
    const body: JoinResponse =
      'personalCode' in input
        ? await withCodeLimit(req, () => join(ctx, input))
        : await join(ctx, input);
    res.status(201).json(body);
  });

  router.post('/participants/login', async (req, res) => {
    const { personalCode } = parse(PersonalLoginRequest, req.body);
    const body: PersonalLoginResponse = await withCodeLimit(req, () => login(ctx, personalCode));
    res.json(body);
  });

  router.get('/participants/me', participant, async (_req, res) => {
    const body: ProgressResponse = await participantProgress(
      ctx,
      participantOf(res),
      sessionTimeoutMinutes,
    );
    res.json(body);
  });

  router.post('/participants/me/withdraw', participant, async (_req, res) => {
    const at = await withdraw(ctx.c, participantOf(res), null, ctx.now());
    ctx.live.participantWithdrawn(participantOf(res)._id);
    const body: WithdrawResponse = { withdrawnAt: at.toISOString() };
    res.json(body);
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
    ctx.live.sessionEnded(session);
    res.json({ session: toSession(session) });
  });

  router.post('/sessions/:id/support', participant, async (req, res) => {
    const { sessionMs } = parse(SupportPollRequest, req.body);
    const body: SupportPollResponse = await pollSupport(
      ctx,
      participantOf(res),
      param(req.params, 'id'),
      sessionMs,
    );
    res.json(body);
  });

  router.post('/events', participant, async (req, res) => {
    const { events } = parse(EventBatch, req.body);
    res.json(await ingest(ctx, participantOf(res), events));
  });

  return router;
}
