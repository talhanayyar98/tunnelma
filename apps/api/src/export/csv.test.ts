import { describe, expect, it } from 'vitest';

import { csvLine } from './csv';

describe('csvLine', () => {
  it('writes missing values as empty fields and booleans as true/false', () => {
    expect(csvLine(['a', null, true, false, 3])).toBe('a,,true,false,3\n');
  });

  it('quotes fields with commas, quotes or line breaks', () => {
    expect(csvLine(['x = "hi", y', 'line1\nline2', 'plain'])).toBe(
      '"x = ""hi"", y","line1\nline2",plain\n',
    );
  });

  it('writes numbers exactly and never -0', () => {
    expect(csvLine([-0, 0.1 + 0.2, 1e21, 40.25])).toBe('0,0.30000000000000004,1e+21,40.25\n');
  });
});
