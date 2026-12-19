import http from 'node:http';
import type { AddressInfo, Socket } from 'node:net';

import { afterEach, describe, expect, it } from 'vitest';

import { KEEP_ALIVE_TIMEOUT_MS, keepIdleConnections } from './keep-alive';

describe('keepIdleConnections', () => {
  let close = (): void => undefined;
  afterEach(() => {
    close();
  });

  it('lets the web server close an idle connection long before the API would', async () => {
    const server = http.createServer((_req, res) => res.end('ok'));
    keepIdleConnections(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    // As the web server forwards /api: Node's global agent keeps idle sockets for 5 s.
    const agent = new http.Agent({ keepAlive: true, timeout: 5_000 });
    close = () => {
      agent.destroy();
      server.close();
    };
    const { port } = server.address() as AddressInfo;

    const idle = new Promise<Socket>((resolve) => agent.once('free', resolve));
    await new Promise<void>((resolve, reject) => {
      http
        .get({ host: '127.0.0.1', port, agent }, (res) => {
          expect(res.headers['keep-alive']).toBe(`timeout=${String(KEEP_ALIVE_TIMEOUT_MS / 1000)}`);
          res.resume().on('end', resolve);
        })
        .on('error', reject);
    });
    const socket = await idle;
    await new Promise((resolve) => setImmediate(resolve));

    // The agent keeps its own 5 s, not the API's announced timeout less a second.
    expect(socket.timeout).toBe(5_000);
    expect(server.keepAliveTimeout - (socket.timeout ?? 0)).toBeGreaterThanOrEqual(60_000);
    expect(server.headersTimeout).toBeGreaterThan(server.keepAliveTimeout);
  });
});
