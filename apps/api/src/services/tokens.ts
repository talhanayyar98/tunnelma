import { randomBytes } from 'node:crypto';

import { sha256 } from './hash';

/** A random secret for cookies and participant tokens (256 bits, URL-safe). */
export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Only hashes of tokens are stored, so a copy of the database gives no working logins. */
export function hashToken(token: string): string {
  return sha256(token);
}
