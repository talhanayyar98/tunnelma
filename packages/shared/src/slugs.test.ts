import { describe, expect, it } from 'vitest';

import { newId, Slug } from './ids';
import { freeSlug, parseSessionRef, sessionRef, SLUG_BASE_MAX, slugFrom } from './slugs';

describe('slugFrom', () => {
  it('makes lowercase words joined by hyphens', () => {
    expect(slugFrom('Emotions in Pair Programming!', 'study')).toBe('emotions-in-pair-programming');
    expect(slugFrom('Demo: introductory Python', 'study')).toBe('demo-introductory-python');
    expect(slugFrom('  Spring 2027 -- week 3  ', 'study')).toBe('spring-2027-week-3');
  });

  it('drops accents', () => {
    expect(slugFrom('Tunnelma: Äänekoski café', 'study')).toBe('tunnelma-aanekoski-cafe');
  });

  it('cuts a long title after a whole word', () => {
    const slug = slugFrom(
      'A very long study title that goes on and on about programming and feelings',
      'study',
    );
    expect(slug).toBe('a-very-long-study-title-that-goes-on-and-on');
    expect(slug.length).toBeLessThanOrEqual(SLUG_BASE_MAX);
    expect(slugFrom('x'.repeat(80), 'study')).toBe('x'.repeat(SLUG_BASE_MAX));
  });

  it('falls back when the title has no letters or digits', () => {
    expect(slugFrom('!!!', 'study')).toBe('study');
    expect(slugFrom('', 'task-set')).toBe('task-set');
  });

  it('never gives a slug that reads as an id', () => {
    const id = newId();
    expect(slugFrom(id, 'study')).toBe(`study-${id}`);
  });

  it('always gives a valid slug', () => {
    for (const title of ['Ωμέγα', 'C++ & Python', '---a---', 'Ä'.repeat(70)]) {
      expect(Slug.safeParse(slugFrom(title, 'study')).success).toBe(true);
    }
  });
});

describe('freeSlug', () => {
  it('numbers a slug that is taken', () => {
    expect(freeSlug('pilot', new Set())).toBe('pilot');
    expect(freeSlug('pilot', new Set(['pilot']))).toBe('pilot-2');
    expect(freeSlug('pilot', new Set(['pilot', 'pilot-2', 'pilot-4']))).toBe('pilot-3');
  });
});

describe('session refs', () => {
  it('name a session by participant code and session number, and a later attempt', () => {
    expect(sessionRef({ participantCode: 'P001', index: 1, attempt: 1 })).toBe('P001-1');
    expect(sessionRef({ participantCode: 'T012', index: 3, attempt: 2 })).toBe('T012-3-a2');
  });

  it('read back, in any case', () => {
    expect(parseSessionRef('P001-1')).toEqual({ participantCode: 'P001', index: 1, attempt: 1 });
    expect(parseSessionRef('t012-3-a2')).toEqual({ participantCode: 'T012', index: 3, attempt: 2 });
  });

  it('refuse anything else', () => {
    for (const ref of ['P01-1', 'P001', 'P001-0', 'P001-1-a0', 'X001-1', 'P001-1-b2', newId()]) {
      expect(parseSessionRef(ref)).toBeNull();
    }
  });
});
