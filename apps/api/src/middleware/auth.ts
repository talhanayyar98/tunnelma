import type { ResearcherRole } from '@tunnelma/shared';
import type { RequestHandler, Response } from 'express';

import type { Collections, ParticipantDoc, ResearcherDoc } from '../db';
import { stringValue } from '../db';
import { HttpError } from '../http';
import { hashToken } from '../services/tokens';

export const LOGIN_COOKIE = 'tunnelma_login';

/** Reads one cookie from the Cookie header. */
export function readCookie(header: string | undefined, name: string): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index > 0 && part.slice(0, index).trim() === name) {
      return decodeURIComponent(part.slice(index + 1).trim());
    }
  }
  return undefined;
}

const RANK: Record<ResearcherRole, number> = { viewer: 0, researcher: 1, admin: 2 };

/**
 * Lets the request through only for a logged-in researcher with at least the given role. Someone
 * with a one-time password gets only the routes that let them replace it (`whileChangingPassword`).
 */
export function requireResearcher(
  c: Collections,
  minimum: ResearcherRole,
  now: () => Date,
  options: { whileChangingPassword?: boolean } = {},
): RequestHandler {
  return async (req, res, next) => {
    const token = readCookie(req.headers.cookie, LOGIN_COOKIE);
    if (!token) throw new HttpError(401, 'not_logged_in', 'Please log in.');
    const login = await c.logins.findOne({ _id: hashToken(token), expiresAt: { $gt: now() } });
    const researcher = login && (await c.researchers.findOne({ _id: login.researcherId }));
    if (!researcher || researcher.disabledAt) {
      throw new HttpError(401, 'not_logged_in', 'Please log in.');
    }
    if (RANK[researcher.role] < RANK[minimum]) {
      throw new HttpError(403, 'forbidden', 'Your role does not allow this.');
    }
    if (researcher.mustChangePassword && !options.whileChangingPassword) {
      throw new HttpError(403, 'password_change_needed', 'Choose your own password first.');
    }
    res.locals.researcher = researcher;
    res.locals.loginId = login._id;
    next();
  };
}

/** Lets the request through only with a valid participant token (Authorization: Bearer …). */
export function requireParticipant(c: Collections): RequestHandler {
  return async (req, res, next) => {
    const header = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const participant = token
      ? await c.participants.findOne({ tokenHashes: stringValue(hashToken(token)) })
      : null;
    if (!participant)
      throw new HttpError(401, 'unknown_participant', 'Please join the study again.');
    if (participant.withdrawnAt) {
      throw new HttpError(410, 'withdrawn', 'You have withdrawn from this study.');
    }
    res.locals.participant = participant;
    next();
  };
}

export function researcherOf(res: Response): ResearcherDoc {
  return res.locals.researcher as ResearcherDoc;
}

export function participantOf(res: Response): ParticipantDoc {
  return res.locals.participant as ParticipantDoc;
}

/**
 * Rejects state-changing requests that a browser marks as coming from another site. Together
 * with the SameSite cookie this stops other sites from acting on a researcher's behalf.
 */
export const rejectCrossSite: RequestHandler = (req, _res, next) => {
  const safe = req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS';
  const site = req.headers['sec-fetch-site'];
  if (!safe && (site === 'cross-site' || site === 'same-site')) {
    throw new HttpError(403, 'cross_site', 'Requests from other sites are not allowed.');
  }
  next();
};
