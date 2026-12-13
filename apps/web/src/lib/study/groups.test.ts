import { DEFAULT_COLLABORATION } from '@tunnelma/shared';
import { describe, expect, it } from 'vitest';

import { collaborationSummary, groupLabel } from './groups';

describe('groupLabel', () => {
  it('names solo work, pairs and larger groups', () => {
    expect([1, 2, 3, 4].map(groupLabel)).toEqual(['Solo', 'Pairs', 'Groups of 3', 'Groups of 4']);
  });
});

describe('collaborationSummary', () => {
  it('says what students get', () => {
    expect(collaborationSummary(DEFAULT_COLLABORATION)).toBe('chat, prompts only logged');
    expect(
      collaborationSummary({
        ...DEFAULT_COLLABORATION,
        chat: false,
        roleSwap: { on: true, everyMin: 5 },
        turnTaking: { ...DEFAULT_COLLABORATION.turnTaking, show: true },
      }),
    ).toBe('no chat, roles swap every 5 min, 1 of 2 prompts shown');
  });
});
