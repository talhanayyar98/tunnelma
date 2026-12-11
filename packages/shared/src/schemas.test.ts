import { describe, expect, it } from 'vitest';

import { ApiError, HealthResponse } from './index';

describe('HealthResponse', () => {
  it('accepts a healthy response', () => {
    const body = { status: 'ok', database: 'up', time: '2026-12-11T10:00:00.000Z' };
    expect(HealthResponse.parse(body)).toEqual(body);
  });

  it('rejects an unknown status and a non-ISO time', () => {
    expect(HealthResponse.safeParse({ status: 'fine', database: 'up', time: 'now' }).success).toBe(
      false,
    );
  });
});

describe('ApiError', () => {
  it('requires a code and a message', () => {
    expect(
      ApiError.safeParse({ error: { code: 'not_found', message: 'No such route' } }).success,
    ).toBe(true);
    expect(ApiError.safeParse({ error: { message: 'No code' } }).success).toBe(false);
  });
});
