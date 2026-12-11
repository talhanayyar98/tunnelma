import { createHash, randomBytes } from 'node:crypto';

/** A random secret for cookies and participant tokens (256 bits, URL-safe). */
export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Only hashes of tokens are stored, so a copy of the database gives no working logins. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
