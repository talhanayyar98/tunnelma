import { describe, expect, it } from 'vitest';

import { initials } from './initials';

describe('initials', () => {
  it('takes the first letters of the first and last word', () => {
    expect(initials('Ada Lovelace')).toBe('AL');
    expect(initials('  Grace  Brewster   Hopper ')).toBe('GH');
  });

  it('takes one letter from a single word', () => {
    expect(initials('admin')).toBe('A');
  });

  it('keeps letters outside ASCII whole', () => {
    expect(initials('émile zola')).toBe('ÉZ');
    expect(initials('𝒜da Byron')).toBe('𝒜B');
  });

  it('gives a placeholder for an empty name', () => {
    expect(initials('   ')).toBe('?');
  });
});
