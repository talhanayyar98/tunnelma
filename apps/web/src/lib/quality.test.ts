import { QualityFlag } from '@tunnelma/shared';
import { describe, expect, it } from 'vitest';

import { FLAG_LABEL, percent } from './quality';

describe('quality in words', () => {
  it('explains every flag', () => {
    for (const flag of QualityFlag.options) expect(FLAG_LABEL[flag].text).toMatch(/\.$/);
    expect(FLAG_LABEL.long_silence.text).toContain('3 min');
  });

  it('shows shares as percentages', () => {
    expect(percent(1)).toBe('100 %');
    expect(percent(0.9951)).toBe('99.5 %');
    expect(percent(null)).toBe('–');
  });
});
