/**
 * The language of participants' pages: the study's, once it is known (ADR 0021). Before that,
 * on the join page, the browser's preferred language decides between English and Finnish.
 * Usable on the server and in the browser; the React side is in `context.tsx`.
 */
import type { StudyLanguage } from '@tunnelma/shared';

import { ApiRequestError } from '../lib/api';
import type { Dictionary } from './en';
import { en } from './en';
import { fi } from './fi';

export type { Dictionary } from './en';

export const DICTIONARIES: Record<StudyLanguage, Dictionary> = { en, fi };

/** Finnish if the first language the browser asks for is Finnish, else English. */
export function preferredLanguage(languages: readonly string[]): StudyLanguage {
  return /^fi(-|$)/i.test(languages[0]?.trim() ?? '') ? 'fi' : 'en';
}

/** The language an `Accept-Language` header asks for first, such as "fi-FI,fi;q=0.9,en;q=0.8". */
export function languageFromHeader(header: string | null): StudyLanguage {
  return preferredLanguage((header ?? '').split(',').map((part) => part.split(';')[0] ?? ''));
}

/** The browser's preferred language; English where there is no browser. */
export function browserLanguage(): StudyLanguage {
  return typeof navigator === 'undefined' ? 'en' : preferredLanguage(navigator.languages);
}

/** A message for participants, from any error: known API errors in their language. */
export function errorText(error: unknown, t: Dictionary): string {
  if (error instanceof ApiRequestError) {
    const { other, ...codes } = t.errors;
    const known: Partial<Record<string, string>> = codes;
    return known[error.code] ?? other(error.message);
  }
  return t.errors.other(error instanceof Error ? error.message : null);
}

/** A date and time for people to read, such as "Mon 14 Dec, 10:00" or "ma 14.12. klo 10.00". */
export function dateTime(iso: string, t: Dictionary): string {
  return new Date(iso).toLocaleString(t.locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** A duration such as "850 ms" or "1.2 s" ("1,2 s" in Finnish). */
export function duration(ms: number, t: Dictionary): string {
  if (ms < 1000) return `${String(Math.round(ms))} ms`;
  const seconds = new Intl.NumberFormat(t.locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(ms / 1000);
  return `${seconds} s`;
}

/** A number of seconds without needless decimals: "10", "2,5" in Finnish. */
export function seconds(ms: number, t: Dictionary): string {
  return new Intl.NumberFormat(t.locale, { maximumFractionDigits: 1 }).format(ms / 1000);
}
