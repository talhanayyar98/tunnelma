import type { MeResponse } from '@tunnelma/shared';
import { ChangePasswordRequest, LoginRequest } from '@tunnelma/shared';
import { Router } from 'express';

import type { AppContext } from '../context';
import { toResearcher } from '../db/mappers';
import { parse, HttpError } from '../http';
import { LIMITS } from '../limits';
import { LOGIN_COOKIE, readCookie, requireResearcher, researcherOf } from '../middleware/auth';
import { audit } from '../services/audit';
import { hashPassword, verifyPassword } from '../services/passwords';
import { FailureLimiter, tooMany } from '../services/rate-limit';
import { hashToken, newToken } from '../services/tokens';

export function authRoutes(ctx: AppContext): Router {
  const router = Router();
  // Failures per address and email: one person's typos never lock out another.
  const limiter = new FailureLimiter(LIMITS.login);
  // Wrong current passwords per account, like failed logins.
  const passwordLimiter = new FailureLimiter(LIMITS.login);
  // Checked when the email is unknown, so both cases take about as long.
  const dummyHash = hashPassword('not-a-real-password');
  const anyRole = requireResearcher(ctx.c, 'viewer', ctx.now, { whileChangingPassword: true });

  router.post('/auth/login', async (req, res) => {
    const body = parse(LoginRequest, req.body);
    const email = body.email.trim().toLowerCase();
    const key = `${req.ip ?? ''}|${email}`;
    const now = ctx.now();
    const wait = limiter.blockedFor(key, now.getTime());
    if (wait > 0)
      tooMany(res, wait, 'too_many_attempts', 'Too many failed attempts. Try again later.');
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

  router.get('/auth/me', anyRole, (_req, res) => {
    const body: MeResponse = { researcher: toResearcher(researcherOf(res)) };
    res.json(body);
  });

  /** Changes your own password; your other logins end, this one stays (ADR 0020). */
  router.post('/auth/password', anyRole, async (req, res) => {
    const researcher = researcherOf(res);
    const now = ctx.now();
    const wait = passwordLimiter.blockedFor(researcher._id, now.getTime());
    if (wait > 0) {
      tooMany(res, wait, 'too_many_attempts', 'Too many wrong passwords. Try again later.');
    }
    const { currentPassword, newPassword } = parse(ChangePasswordRequest, req.body);
    if (!(await verifyPassword(currentPassword, researcher.passwordHash))) {
      passwordLimiter.fail(researcher._id, now.getTime());
      throw new HttpError(400, 'wrong_password', 'Your current password is not right.');
    }
    passwordLimiter.reset(researcher._id);
    if (newPassword === currentPassword) {
      throw new HttpError(400, 'same_password', 'Choose a password other than the current one.');
    }
    const updated = await ctx.c.researchers.findOneAndUpdate(
      { _id: researcher._id },
      { $set: { passwordHash: await hashPassword(newPassword), mustChangePassword: false } },
      { returnDocument: 'after' },
    );
    if (!updated) throw new HttpError(401, 'not_logged_in', 'Please log in.');
    await ctx.c.logins.deleteMany({
      researcherId: researcher._id,
      _id: { $ne: res.locals.loginId as string },
    });
    await audit(ctx.c, {
      actor: researcher,
      action: 'researcher.password_change',
      target: { kind: 'researcher', id: researcher._id, label: researcher.name },
      at: now,
    });
    const body: MeResponse = { researcher: toResearcher(updated) };
    res.json(body);
  });

  return router;
}
