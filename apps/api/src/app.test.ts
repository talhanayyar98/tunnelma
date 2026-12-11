import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { ApiError, HealthResponse } from '@tunnelma/shared';
import { describe, expect, it } from 'vitest';

import { createApp } from './app';

/** Starts the app on a free port, runs `fn` against it, then stops it. */
async function withApp(
  pingDatabase: () => Promise<boolean>,
  fn: (base: string) => Promise<void>,
): Promise<void> {
  const server = createApp({ pingDatabase }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    server.close();
  }
}

describe('GET /api/health', () => {
  it('reports ok when the database answers', async () => {
    await withApp(
      () => Promise.resolve(true),
      async (base) => {
        const res = await fetch(`${base}/api/health`);
        expect(res.status).toBe(200);
        expect(res.headers.get('cache-control')).toBe('no-store');
        const body = HealthResponse.parse(await res.json());
        expect(body).toMatchObject({ status: 'ok', database: 'up' });
      },
    );
  });

  it('reports degraded when the database does not answer', async () => {
    await withApp(
      () => Promise.resolve(false),
      async (base) => {
        const body = HealthResponse.parse(await (await fetch(`${base}/api/health`)).json());
        expect(body).toMatchObject({ status: 'degraded', database: 'down' });
      },
    );
  });
});

describe('errors', () => {
  it('answers unknown routes with a not_found ApiError', async () => {
    await withApp(
      () => Promise.resolve(true),
      async (base) => {
        const res = await fetch(`${base}/api/nope`);
        expect(res.status).toBe(404);
        expect(ApiError.parse(await res.json()).error.code).toBe('not_found');
      },
    );
  });

  it('answers invalid JSON with a bad_request ApiError', async () => {
    await withApp(
      () => Promise.resolve(true),
      async (base) => {
        const res = await fetch(`${base}/api/health`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{not json',
        });
        expect(res.status).toBe(400);
        expect(ApiError.parse(await res.json()).error.code).toBe('bad_request');
      },
    );
  });
});
