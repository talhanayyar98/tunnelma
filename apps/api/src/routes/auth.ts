import type { MeResponse } from '@tunnelma/shared';
import { LoginRequest } from '@tunnelma/shared';
import { Router } from 'express';

import type { AppContext } from '../context';
import { toResearcher } from '../db/mappers';
import { parse, HttpError } from '../http';
import { LOGIN_COOKIE, readCookie, requireResearcher, researcherOf } from '../middleware/auth';
import { hashPassword, verifyPassword } from '../services/passwords';
import { FailureLimiter } from '../services/rate-limit';
import { hashToken, newToken } from '../services/tokens';

/** 10 failed attempts per email and address within 15 minutes block further tries for a while. */
const MAX_FAILURES = 10;
const FAILURE_WINDOW_MS = 15 * 60_000;

export function authRoutes(ctx: AppContext): Router {
  const router = Router();
  const limiter = new FailureLimiter(MAX_FAILURES, FAILURE_WINDOW_MS);
  // Checked when the email is unknown, so both cases take about as long.
  const dummyHash = hashPassword('not-a-real-password');

  router.post('/auth/login', async (req, res) => {
    const body = parse(LoginRequest, req.body);
    const email = body.email.trim().toLowerCase();
    const key = `${req.ip ?? ''}|${email}`;
    const now = ctx.now();
    if (limiter.isBlocked(key, now.getTime())) {
      throw new HttpError(429, 'too_many_attempts', 'Too many failed attempts. Try again later.');
    }
    const researcher = await ctx.c.researchers.findOne({ email });
    const ok = await verifyPassword(body.password, researcher?.passwordHash ?? (await dummyHash));
    if (!researcher || !ok || researcher.disabledAt) {
      limiter.fail(key, now.getTime());
      throw new HttpError(401, 'invalid_login', 'The email or password is wrong.');
    }
    limiter.reset(key);

    const token = newToken();
    const maxAge = ctx.config.LOGIN_HOURS * 3_600_000;
    await ctx.c.logins.insertOne({
      _id: hashToken(token),
      researcherId: researcher._id,
      createdAt: now,
      expiresAt: new Date(now.getTime() + maxAge),
    });
    res.cookie(LOGIN_COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: ctx.config.COOKIE_SECURE,
      path: '/',
      maxAge,
    });
    const response: MeResponse = { researcher: toResearcher(researcher) };
    res.json(response);
  });

  router.post('/auth/logout', async (req, res) => {
    const token = readCookie(req.headers.cookie, LOGIN_COOKIE);
    if (token) await ctx.c.logins.deleteOne({ _id: hashToken(token) });
    res.clearCookie(LOGIN_COOKIE, { path: '/' });
    res.status(204).end();
  });

  router.get('/auth/me', requireResearcher(ctx.c, 'viewer', ctx.now), (_req, res) => {
    const body: MeResponse = { researcher: toResearcher(researcherOf(res)) };
    res.json(body);
  });

  return router;
}
