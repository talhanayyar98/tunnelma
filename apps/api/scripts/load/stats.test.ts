import { describe, expect, it } from 'vitest';

import { parseSize } from './stats';

describe('parseSize', () => {
  it('reads the sizes docker stats writes, in MiB', () => {
    expect(parseSize('512KiB')).toBe(0.5);
    expect(parseSize('123.5MiB')).toBe(123.5);
    expect(parseSize('1.5GiB ')).toBe(1536);
    expect(parseSize('1048576B')).toBe(1);
    expect(parseSize('100MB')).toBeCloseTo(95.37, 2);
  });

  it('is NaN for anything else', () => {
    expect(parseSize('--')).toBeNaN();
  });
});
