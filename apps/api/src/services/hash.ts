import { createHash } from 'node:crypto';

/** SHA-256 of a text as bytes: the seed of an id that is the same for the same input. */
export function digest(text: string): Uint8Array {
  return createHash('sha256').update(text).digest();
}

/** SHA-256 of a text as hex: the fingerprint stored with consent texts and prompts. */
export function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}
