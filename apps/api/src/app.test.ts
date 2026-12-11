import { ApiError, HealthResponse } from '@tunnelma/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { TestApp } from './test/app';
import { startTestApp } from './test/app';

let app: TestApp;
beforeAll(async () => {
  app = await startTestApp();
});
afterAll(() => app.close());

describe('GET /api/health', () => {
  it('reports ok when the database answers', async () => {
    const res = await app.request('GET', '/api/health');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(HealthResponse.parse(res.body)).toMatchObject({ status: 'ok', database: 'up' });
  });

  it('reports degraded when the database does not answer', async () => {
    const down = await startTestApp({ ping: false });
    try {
      const res = await down.request('GET', '/api/health');
      expect(HealthResponse.parse(res.body)).toMatchObject({
        status: 'degraded',
        database: 'down',
      });
    } finally {
      await down.close();
    }
  });
});

describe('errors', () => {
  it('answers unknown routes with a not_found ApiError', async () => {
    const res = await app.request('GET', '/api/nope');
    expect(res.status).toBe(404);
    expect(ApiError.parse(res.body).error.code).toBe('not_found');
  });

  it('answers invalid JSON with a bad_request ApiError', async () => {
    const res = await fetch(`${app.base}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{not json',
    });
    expect(res.status).toBe(400);
    expect(ApiError.parse(await res.json()).error.code).toBe('bad_request');
  });

  it('lists what is wrong with an invalid body', async () => {
    const res = await app.request('POST', '/api/auth/login', { body: { email: 'nope' } });
    expect(res.status).toBe(400);
    const error = ApiError.parse(res.body).error;
    expect(error.code).toBe('invalid_request');
    expect(JSON.stringify(error.details)).toContain('email');
  });
});
