import type {
  AuditAction,
  ResearcherAccountResponse,
  ResearcherListResponse,
} from '@tunnelma/shared';
import { CreateResearcherRequest, UpdateResearcherRequest } from '@tunnelma/shared';
import { Router } from 'express';
import { MongoServerError } from 'mongodb';

import type { AppContext } from '../context';
import type { ResearcherDoc } from '../db';
import { toResearcher } from '../db/mappers';
import { HttpError, param, parse } from '../http';
import { requireResearcher, researcherOf } from '../middleware/auth';
import { audit } from '../services/audit';
import { generatePassword, hashPassword } from '../services/passwords';
import { createResearcher } from '../services/researchers';

/**
 * Accounts, for admins (ADR 0020): a new account and a reset get a one-time password, shown once,
 * that its owner must replace at first login. Deactivating or resetting ends the account's
 * logins. Admins cannot change their own account here, so there is always an active admin.
 */
export function researcherRoutes(ctx: AppContext): Router {
  const router = Router();
  const admin = requireResearcher(ctx.c, 'admin', ctx.now);
  const target = (r: ResearcherDoc) => ({ kind: 'researcher' as const, id: r._id, label: r.name });

  router.get('/researchers', admin, async (_req, res) => {
    const docs = await ctx.c.researchers.find().sort({ name: 1, email: 1 }).toArray();
    const body: ResearcherListResponse = { researchers: docs.map(toResearcher) };
    res.json(body);
  });

  router.post('/researchers', admin, async (req, res) => {
    const input = parse(CreateResearcherRequest, req.body);
    const password = generatePassword();
    const now = ctx.now();
    let doc: ResearcherDoc;
    try {
      doc = await createResearcher(ctx.c, { ...input, password, mustChangePassword: true }, now);
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) {
        throw new HttpError(409, 'email_taken', 'An account with this email already exists.');
      }
      throw error;
    }
    await audit(ctx.c, {
      actor: researcherOf(res),
      action: 'researcher.create',
      target: target(doc),
      details: `${doc.email}, ${doc.role}`,
      at: now,
    });
    const body: ResearcherAccountResponse = {
      researcher: toResearcher(doc),
      oneTimePassword: password,
    };
    res.status(201).json(body);
  });

  router.patch('/researchers/:id', admin, async (req, res) => {
    const change = parse(UpdateResearcherRequest, req.body);
    const actor = researcherOf(res);
    const id = param(req.params, 'id');
    if (id === actor._id) {
      throw new HttpError(
        409,
        'own_account',
        'Change your own password on your account page; another admin can change your role.',
      );
    }
    const doc = await ctx.c.researchers.findOne({ _id: id });
    if (!doc) throw new HttpError(404, 'not_found', 'No such account.');
    const now = ctx.now();
    const set: Partial<ResearcherDoc> = {};
    const entries: { action: AuditAction; details: string | null }[] = [];
    let oneTimePassword: string | null = null;

    if (change.role !== undefined && change.role !== doc.role) {
      set.role = change.role;
      entries.push({ action: 'researcher.role', details: `${doc.role} → ${change.role}` });
    }
    if (change.disabled === true && doc.disabledAt === null) {
      set.disabledAt = now;
      entries.push({ action: 'researcher.disable', details: null });
    }
    if (change.disabled === false && doc.disabledAt !== null) {
      set.disabledAt = null;
      entries.push({ action: 'researcher.enable', details: null });
    }
    if (change.resetPassword) {
      oneTimePassword = generatePassword();
      set.passwordHash = await hashPassword(oneTimePassword);
      set.mustChangePassword = true;
      entries.push({ action: 'researcher.password_reset', details: null });
    }

    const updated = await ctx.c.researchers.findOneAndUpdate(
      { _id: id },
      { $set: set },
      { returnDocument: 'after' },
    );
    if (!updated) throw new HttpError(404, 'not_found', 'No such account.');
    // A deactivated account, or one whose password was reset, is logged out everywhere.
    if (set.disabledAt || change.resetPassword) await ctx.c.logins.deleteMany({ researcherId: id });
    for (const entry of entries) {
      await audit(ctx.c, { actor, ...entry, target: target(updated), at: now });
    }
    const body: ResearcherAccountResponse = { researcher: toResearcher(updated), oneTimePassword };
    res.json(body);
  });

  return router;
}
