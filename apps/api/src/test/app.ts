/** Starts the API against a throwaway MongoDB database for integration tests. */
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import type { ResearcherRole } from '@tunnelma/shared';
import { loadTasks } from '@tunnelma/tasks';
import type { Express } from 'express';

import { createApp } from '../app';
import { Background } from '../background';
import { createLogger } from '../log';
import { LiveHub } from '../live/hub';
import type { Database, ResearcherDoc } from '../db';
import { createDatabase } from '../db';
import { prepareDatabase } from '../db/migrations';
import { FakeProvider } from '../services/llm/fake';
import type { LlmProviders } from '../services/llm/provider';
import type { MlService } from '../services/ml/client';
import { createResearcher } from '../services/researchers';

const MONGODB_URI = process.env.MONGODB_TEST_URI ?? 'mongodb://127.0.0.1:27018';
const TASKS = loadTasks();
export const PASSWORD = 'correct horse battery staple';

export interface TestResponse {
  status: number;
  body: unknown;
  headers: Headers;
}

export interface RequestOptions {
  body?: unknown;
  cookie?: string;
  token?: string;
  headers?: Record<string, string>;
}

export interface TestApp {
  base: string;
  /** The Express app, to list its routes. */
  app: Express;
  database: Database;
  request(method: string, path: string, options?: RequestOptions): Promise<TestResponse>;
  /** Creates a researcher with the role and logs in; returns the cookie to send. */
  login(role?: ResearcherRole): Promise<{ cookie: string; researcher: ResearcherDoc }>;
  /** Makes a task set with these tasks through the API; returns its id. */
  taskSet(cookie: string, taskIds: string[]): Promise<string>;
  /** The live connection, with `live: true`; its WebSocket address. */
  live: LiveHub | null;
  wsUrl: string;
  /** Closes the live connection (saving its rooms) and starts a new one, as a restart would. */
  restartLive(): Promise<void>;
  /** Waits until background work, such as writing hints, has finished. */
  idle(): Promise<void>;
  close(): Promise<void>;
}

export async function startTestApp(
  options: {
    now?: () => Date;
    ping?: boolean;
    ready?: () => boolean;
    live?: boolean;
    /** Language models; by default the fake one only. */
    llm?: LlmProviders;
    /** The ML service; by default none, so estimates are `unknown`. */
    ml?: MlService;
  } = {},
): Promise<TestApp> {
  const database = createDatabase(MONGODB_URI, `tunnelma_test_${randomUUID().slice(0, 8)}`);
  if (!(await database.ping())) {
    await database.close();
    throw new Error('API tests need MongoDB on 127.0.0.1:27018. Run `docker compose up -d mongo`.');
  }
  await prepareDatabase(database.collections, TASKS);
  const appDatabase: Database =
    options.ping === false ? { ...database, ping: () => Promise.resolve(false) } : database;
  const makeLive = (): LiveHub =>
    new LiveHub({
      c: database.collections,
      ...(options.now && { now: options.now }),
      log: () => undefined,
    });
  let live = options.live ? makeLive() : null;
  const background = new Background(
    createLogger({ format: 'text', level: 'error', write: () => undefined }),
  );
  const app = createApp({
    llm: options.llm ?? { fake: new FakeProvider() },
    ...(options.ml && { ml: options.ml }),
    background,
    database: appDatabase,
    config: { COOKIE_SECURE: false, LOGIN_HOURS: 12, SESSION_TIMEOUT_MINUTES: 120 },
    ...(options.now && { now: options.now }),
    ...(options.ready && { ready: options.ready }),
    // Through a function, so that restartLive's new hub is the one told.
    live: {
      sessionEnded: (session) => live?.sessionEnded(session),
      participantWithdrawn: (id) => live?.participantWithdrawn(id),
    },
  });
  const server = app.listen(0, '127.0.0.1');
  server.on('upgrade', (req, socket, head: Buffer) => {
    if (live) live.handleUpgrade(req, socket, head);
    else socket.destroy();
  });
  await once(server, 'listening');
  const port = (server.address() as AddressInfo).port;
  const base = `http://127.0.0.1:${String(port)}`;

  const request = async (
    method: string,
    path: string,
    opts: RequestOptions = {},
  ): Promise<TestResponse> => {
    const headers: Record<string, string> = { ...opts.headers };
    if (opts.body !== undefined) headers['content-type'] = 'application/json';
    if (opts.cookie) headers.cookie = opts.cookie;
    if (opts.token) headers.authorization = `Bearer ${opts.token}`;
    const res = await fetch(base + path, {
      method,
      headers,
      ...(opts.body !== undefined && { body: JSON.stringify(opts.body) }),
    });
    const type = res.headers.get('content-type') ?? '';
    const body: unknown = type.includes('json') ? await res.json() : await res.text();
    return { status: res.status, body, headers: res.headers };
  };

  let counter = 0;
  return {
    base,
    app,
    database,
    request,
    async login(role = 'researcher') {
      counter += 1;
      const email = `${role}${String(counter)}@example.org`;
      const researcher = await createResearcher(database.collections, {
        email,
        name: `Test ${role}`,
        role,
        password: PASSWORD,
      });
      const res = await request('POST', '/api/auth/login', { body: { email, password: PASSWORD } });
      const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
      if (res.status !== 200 || !cookie) throw new Error(`Login failed: ${String(res.status)}`);
      return { cookie, researcher };
    },
    async taskSet(cookie, taskIds) {
      counter += 1;
      const res = await request('POST', '/api/task-sets', {
        cookie,
        body: { title: `Set ${String(counter)}`, taskIds },
      });
      const id = (res.body as { taskSet?: { id?: string } }).taskSet?.id;
      if (res.status !== 201 || !id) throw new Error(`Task set failed: ${String(res.status)}`);
      return id;
    },
    get live() {
      return live;
    },
    wsUrl: `ws://127.0.0.1:${String(port)}/api/live`,
    async restartLive() {
      await live?.close();
      live = makeLive();
    },
    idle: () => background.idle(),
    async close() {
      await background.idle();
      await live?.close();
      server.close();
      await database.db.dropDatabase();
      await database.close();
    },
  };
}
