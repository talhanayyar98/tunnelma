import type { ResearcherRole } from '@tunnelma/shared';
import { newId } from '@tunnelma/shared';

import type { Collections, ResearcherDoc } from '../db';
import { hashPassword } from './passwords';

export interface NewResearcher {
  email: string;
  name: string;
  role: ResearcherRole;
  password: string;
  /** True for a one-time password, which its owner must replace at first login. */
  mustChangePassword?: boolean;
}

/** Creates an account. Emails are stored in lower case and must be unique. */
export async function createResearcher(
  c: Collections,
  input: NewResearcher,
  now = new Date(),
): Promise<ResearcherDoc> {
  const doc: ResearcherDoc = {
    _id: newId(),
    email: input.email.trim().toLowerCase(),
    name: input.name.trim(),
    role: input.role,
    passwordHash: await hashPassword(input.password),
    createdAt: now,
    disabledAt: null,
    mustChangePassword: input.mustChangePassword ?? false,
  };
  await c.researchers.insertOne(doc);
  return doc;
}
