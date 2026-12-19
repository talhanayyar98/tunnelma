import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import express from 'express';
import type { Express } from 'express';
import { describe, expect, it } from 'vitest';

import type { LogLevel, Logger } from './log';
import { createLogger, requestLog } from './log';

interface Line {
  line: string;
  level: LogLevel;
}

function capture(
  format: 'json' | 'text' = 'json',
  level?: LogLevel,
): { lines: Line[]; log: Logger } {
  const lines: Line[] = [];
  const log = createLogger({
    format,
    ...(level && { level }),
    write: (line, at) => lines.push({ line, level: at }),
    now: () => AT,
  });
  return { lines, log };
}

const AT = new Date('2026-12-18T12:00:00.000Z');

/** Serves the app on a free port for one request, then closes it. */
async function call(app: Express, path: string, init?: RequestInit): Promise<Response> {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const { port } = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${String(port)}${path}`, init);
    await response.arrayBuffer();
    return response;
  } finally {
    server.close();
  }
}

/** An app like the API: its own health route, and a router mounted at /api. */
function apiLike(log: Logger): Express {
  const app = express();
  app.use(requestLog(log));
  app.use(express.json());
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
  const router = express.Router();
  router.post('/join/:code', (_req, res) => {
    res.status(201).json({ ok: true });
  });
  router.get('/boom', () => {
    throw new Error('boom');
  });
  app.use('/api', router);
  app.use((_req, res) => {
    res.status(404).end();
  });
  app.use(((_error, _req, res, _next) => {
    res.status(500).end();
  }) as express.ErrorRequestHandler);
  return app;
}

const parsed = (line: Line | undefined): Record<string, unknown> =>
  JSON.parse(line?.line ?? '{}') as Record<string, unknown>;

describe('createLogger', () => {
  it('writes one JSON object per line, with the error described', () => {
    const { lines, log } = capture();
    log.info('started', { port: 4000 });
    log.error('export failed', new TypeError('bad'), { requestId: 'r1' });
    expect(lines).toHaveLength(2);
    expect(parsed(lines[0])).toEqual({
      time: AT.toISOString(),
      level: 'info',
      msg: 'started',
      port: 4000,
    });
    expect(lines[1]?.level).toBe('error');
    const failure = parsed(lines[1]);
    expect(failure).toMatchObject({
      level: 'error',
      msg: 'export failed',
      requestId: 'r1',
      error: { name: 'TypeError', message: 'bad' },
    });
    expect((failure.error as { stack: string }).stack).toContain('TypeError: bad');
  });

  it('writes plain text for development', () => {
    const { lines, log } = capture('text');
    log.warn('slow', { ms: 12 });
    log.error('failed', 'not an Error');
    expect(lines.map((l) => l.line)).toEqual([
      '[api] slow ms=12',
      '[api] failed: string: not an Error',
    ]);
  });

  it('drops messages below its level', () => {
    const { lines, log } = capture('text', 'warn');
    log.info('hidden');
    log.warn('shown');
    expect(lines.map((l) => l.line)).toEqual(['[api] shown']);
  });
});

describe('requestLog', () => {
  it('logs the route pattern, never the URL, body, headers or address', async () => {
    const { lines, log } = capture();
    const response = await call(apiLike(log), '/api/join/SECRET1?ref=SECRET2', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer SECRET3',
        cookie: 'tunnelma_login=SECRET4',
        'x-forwarded-for': '203.0.113.7',
      },
      body: JSON.stringify({ answer: 'SECRET5' }),
    });

    expect(response.status).toBe(201);
    const requestId = response.headers.get('x-request-id');
    expect(requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(lines).toHaveLength(1);
    expect(parsed(lines[0])).toMatchObject({
      msg: 'request',
      requestId,
      method: 'POST',
      route: '/api/join/:code',
      status: 201,
    });
    expect(lines[0]?.line).not.toMatch(/SECRET|203\.0\.113/);
  });

  it('skips successful health checks and names requests without a route', async () => {
    const { lines, log } = capture();
    const app = apiLike(log);
    expect((await call(app, '/api/health')).status).toBe(200);
    expect((await call(app, '/api/nothing-here')).status).toBe(404);
    expect(lines.map(parsed)).toEqual([
      expect.objectContaining({ route: '(no route)', status: 404 }),
    ]);
  });

  it('logs server errors as warnings', async () => {
    const { lines, log } = capture();
    expect((await call(apiLike(log), '/api/boom')).status).toBe(500);
    expect(lines).toHaveLength(1);
    expect(lines[0]?.level).toBe('warn');
    expect(parsed(lines[0])).toMatchObject({
      msg: 'request failed',
      route: '/api/boom',
      status: 500,
    });
  });
});
