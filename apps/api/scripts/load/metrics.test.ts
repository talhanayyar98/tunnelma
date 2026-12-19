import { describe, expect, it } from 'vitest';

import { Metrics, percentile, summarize } from './metrics';

describe('percentile', () => {
  const values = Array.from({ length: 100 }, (_, i) => i + 1);

  it('takes the nearest rank', () => {
    expect(percentile(values, 0.5)).toBe(50);
    expect(percentile(values, 0.95)).toBe(95);
    expect(percentile(values, 0.99)).toBe(99);
    expect(percentile(values, 1)).toBe(100);
    expect(percentile([7], 0.99)).toBe(7);
  });

  it('is 0 without values', () => {
    expect(percentile([], 0.5)).toBe(0);
  });
});

describe('summarize', () => {
  it('sorts the values first', () => {
    expect(summarize([30, 10, 20], 2)).toEqual({
      count: 3,
      errors: 2,
      p50: 20,
      p95: 30,
      p99: 30,
      max: 30,
    });
  });
});

describe('Metrics', () => {
  it('keeps times, errors and counters per route', () => {
    const metrics = new Metrics();
    metrics.time('POST /api/events', 12);
    metrics.time('POST /api/events', 8);
    metrics.error('POST /api/events', '503');
    metrics.error('GET /api/time', 'ECONNRESET');
    metrics.count('runs');
    metrics.count('runs', 2);

    expect(metrics.routes()).toEqual([
      {
        route: 'GET /api/time',
        summary: { count: 0, errors: 1, p50: 0, p95: 0, p99: 0, max: 0 },
        errors: { ECONNRESET: 1 },
      },
      {
        route: 'POST /api/events',
        summary: { count: 2, errors: 1, p50: 8, p95: 12, p99: 12, max: 12 },
        errors: { 503: 1 },
      },
    ]);
    expect(metrics.counters()).toEqual({ runs: 3 });
    expect(metrics.counter('runs')).toBe(3);
    expect(metrics.counter('nothing')).toBe(0);
  });
});
