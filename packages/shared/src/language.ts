/**
 * The language participants see. A study chooses English or Finnish, and everything its
 * participants read follows it: the web app's own words, and the texts the server writes for
 * them, such as why a hint appeared. Researchers' pages stay in English.
 */
import { z } from 'zod';

export const STUDY_LANGUAGES = ['en', 'fi'] as const;
export const StudyLanguage = z
  .enum(STUDY_LANGUAGES)
  .describe('Language participants see: en (English) or fi (Finnish). Fixed once the study opens.');
export type StudyLanguage = z.infer<typeof StudyLanguage>;

/** The names researchers choose from. */
export const LANGUAGE_NAMES: Record<StudyLanguage, string> = { en: 'English', fi: 'Finnish' };

/** A number of seconds for people: "2 min", or "45 s" if not whole minutes. Both languages. */
export function formatSeconds(sec: number): string {
  return sec % 60 === 0 ? `${String(sec / 60)} min` : `${String(sec)} s`;
}

const AND: Record<StudyLanguage, string> = { en: 'and', fi: 'ja' };

/** "a", "a and b", "a, b and c"; in Finnish "a, b ja c". */
export function listOf(words: readonly string[], language: StudyLanguage = 'en'): string {
  return words.length < 2
    ? (words[0] ?? '')
    : `${words.slice(0, -1).join(', ')} ${AND[language]} ${words.at(-1) ?? ''}`;
}
