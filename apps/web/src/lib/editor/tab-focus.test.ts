import { describe, expect, it } from 'vitest';

import { tabFocusKeys } from './tab-focus';

describe('tabFocusKeys', () => {
  it('is Ctrl+Shift+M on Apple systems', () => {
    expect(
      tabFocusKeys('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/143'),
    ).toBe('Ctrl+Shift+M');
    expect(tabFocusKeys('Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15')).toBe(
      'Ctrl+Shift+M',
    );
  });

  it('is Ctrl+M elsewhere', () => {
    expect(tabFocusKeys('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/143')).toBe('Ctrl+M');
    expect(tabFocusKeys('Mozilla/5.0 (X11; Linux x86_64) Firefox/146')).toBe('Ctrl+M');
    expect(tabFocusKeys('')).toBe('Ctrl+M');
  });
});
