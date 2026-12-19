import { describe, expect, it } from 'vitest';

import { FailureLimiter, RequestLimiter } from './rate-limit';

describe('RequestLimiter', () => {
  it('lets max requests through in a window, then says how long to wait', () => {
    const limiter = new RequestLimiter({ max: 3, windowMs: 10_000 });
    expect([1, 2, 3].map(() => limiter.take('a', 1_000))).toEqual([0, 0, 0]);
    // The window started at 1 s and ends at 11 s: 8.5 s left, rounded up.
    expect(limiter.take('a', 2_500)).toBe(9);
    expect(limiter.take('b', 2_500)).toBe(0);
    expect(limiter.take('a', 11_000)).toBe(0);
  });

  it('forgets keys whose window has passed once many have piled up', () => {
    const limiter = new RequestLimiter({ max: 1, windowMs: 1_000 });
    for (let i = 0; i < 10_000; i += 1) limiter.take(`old${String(i)}`, 0);
    limiter.take('new', 5_000);
    // A fresh count for a key seen before the sweep: its window had passed.
    expect(limiter.take('old1', 5_000)).toBe(0);
  });
});

describe('FailureLimiter', () => {
  it('blocks a key after max failures until the window ends; a success resets it', () => {
    const limiter = new FailureLimiter({ max: 2, windowMs: 60_000 });
    limiter.fail('k', 0);
    expect(limiter.blockedFor('k', 0)).toBe(0);
    limiter.fail('k', 1_000);
    expect(limiter.blockedFor('k', 1_000)).toBe(59);
    expect(limiter.blockedFor('other', 1_000)).toBe(0);
    expect(limiter.blockedFor('k', 60_000)).toBe(0);
    limiter.fail('k', 60_000);
    limiter.fail('k', 60_000);
    limiter.reset('k');
    expect(limiter.blockedFor('k', 60_000)).toBe(0);
  });
});
