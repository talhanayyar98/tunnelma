import { describe, expect, it } from 'vitest';

import { fromLocalInput, toLocalInput } from './dates';

describe('datetime-local values', () => {
  it('go there and back', () => {
    const iso = new Date(2026, 11, 14, 9, 5).toISOString();
    expect(toLocalInput(iso)).toBe('2026-12-14T09:05');
    expect(fromLocalInput('2026-12-14T09:05')).toBe(iso);
  });

  it('are empty for no date', () => {
    expect(toLocalInput(null)).toBe('');
    expect(fromLocalInput('')).toBeNull();
    expect(fromLocalInput('2026-12-')).toBeNull();
  });
});
