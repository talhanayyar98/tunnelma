import { describe, expect, it } from 'vitest';

import { retentionEnd } from './retention';

describe('retentionEnd', () => {
  const closed = {
    status: 'closed' as const,
    closedAt: '2026-12-01T10:00:00.000Z',
    retentionDays: 30,
    dataDeletedAt: null,
  };

  it('is the closing time plus the days to keep', () => {
    expect(retentionEnd(closed)?.toISOString()).toBe('2026-12-31T10:00:00.000Z');
    expect(retentionEnd({ ...closed, closedAt: new Date(closed.closedAt) })).toEqual(
      new Date('2026-12-31T10:00:00.000Z'),
    );
  });

  it('is empty for open studies, studies without a limit, and data already deleted', () => {
    expect(retentionEnd({ ...closed, status: 'active' })).toBeNull();
    expect(retentionEnd({ ...closed, retentionDays: null })).toBeNull();
    expect(retentionEnd({ ...closed, dataDeletedAt: '2026-12-31T10:05:00.000Z' })).toBeNull();
  });
});
