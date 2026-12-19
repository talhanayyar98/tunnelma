import { describe, expect, it } from 'vitest';

import { ApiRequestError } from '../lib/api';
import { en } from './en';
import { fi } from './fi';
import { duration, errorText, languageFromHeader, preferredLanguage, seconds } from './language';

type Shape = string | Shape[] | { [key: string]: Shape };

/** The dictionary's structure: each text by its kind, so two languages can be compared. */
function shape(value: unknown): Shape {
  if (typeof value === 'string') return 'text';
  if (typeof value === 'function') return 'function';
  if (Array.isArray(value)) return value.map(shape);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, shape(v)]));
  }
  return String(value);
}

/** Every text of a dictionary, with functions called with sample arguments. */
function texts(value: unknown, path = ''): [string, unknown][] {
  if (typeof value === 'function') {
    return [[path, (value as (...a: unknown[]) => unknown)('2', '3', '2')]];
  }
  if (typeof value === 'string') return [[path, value]];
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, v]) => texts(v, `${path}.${key}`));
  }
  return [];
}

describe('the dictionaries', () => {
  it('have a Finnish text for every English one, and no other', () => {
    const { locale: enLocale, ...english } = en;
    const { locale: fiLocale, ...finnish } = fi;
    expect(shape(finnish)).toEqual(shape(english));
    expect(enLocale).toBeUndefined();
    expect(fiLocale).toBe('fi-FI');
  });

  it('have no empty texts', () => {
    for (const dictionary of [en, fi]) {
      for (const [path, text] of texts(dictionary)) {
        expect(typeof text, path).toBe('string');
        expect(String(text).trim(), path).not.toBe('');
      }
    }
  });
});

describe('the language before a study is known', () => {
  it('is Finnish only when the browser asks for Finnish first', () => {
    expect(languageFromHeader('fi-FI,fi;q=0.9,en;q=0.8')).toBe('fi');
    expect(languageFromHeader('fi')).toBe('fi');
    expect(languageFromHeader('en-GB,fi;q=0.8')).toBe('en');
    expect(languageFromHeader('sv-FI')).toBe('en');
    expect(languageFromHeader('')).toBe('en');
    expect(languageFromHeader(null)).toBe('en');
    expect(preferredLanguage(['FI-fi'])).toBe('fi');
    expect(preferredLanguage(['fil'])).toBe('en');
  });
});

describe('errorText', () => {
  const known = new ApiRequestError(403, 'study_closed', 'This study is not open at the moment.');
  const unknown = new ApiRequestError(400, 'odd_case', 'Something specific went wrong.');

  it('words the errors participants meet in their language', () => {
    expect(errorText(known, en)).toBe(en.errors.study_closed);
    expect(errorText(known, fi)).toBe(fi.errors.study_closed);
  });

  it('shows the server’s message for other errors in English, a general one in Finnish', () => {
    expect(errorText(unknown, en)).toBe('Something specific went wrong.');
    expect(errorText(unknown, fi)).toBe('Jokin meni vikaan. Yritä uudelleen.');
    expect(errorText(new Error('boom'), fi)).toBe('Jokin meni vikaan. Yritä uudelleen.');
  });
});

describe('numbers', () => {
  it('are written as each language writes them', () => {
    expect(duration(850, en)).toBe('850 ms');
    expect(duration(1234, en)).toBe('1.2 s');
    expect(duration(1234, fi)).toBe('1,2 s');
    expect(seconds(10_000, fi)).toBe('10');
    expect(seconds(2_500, fi)).toBe('2,5');
  });
});
