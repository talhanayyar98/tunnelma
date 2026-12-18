import { readFileSync } from 'node:fs';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { LIMITS } from './limits';
import { ROUTES, withRouteTables } from './route-list';
import type { TestApp } from './test/app';
import { startTestApp } from './test/app';

/** What the route list needs of Express's router layers. */
interface Layer {
  route?: { path: string; methods: Record<string, boolean> };
  handle?: { stack?: Layer[] };
}

/** "METHOD /path" of every route the app serves. Routers are mounted at /api (app.ts). */
function served(stack: Layer[], prefix = ''): string[] {
  return stack.flatMap((layer) => {
    const { route } = layer;
    if (route) {
      return Object.keys(route.methods).map((m) => `${m.toUpperCase()} ${prefix}${route.path}`);
    }
    return layer.handle?.stack ? served(layer.handle.stack, '/api') : [];
  });
}

/** Queries some routes need to be open to their role. */
const QUERY: Record<string, string> = { '/api/audit': '?studyId=X1' };

/** A path with its parameters filled in: nothing needs to exist, the access check comes first. */
const pathOf = (path: string): string => path.replaceAll(/:\w+/g, 'X1') + (QUERY[path] ?? '');

let app: TestApp;
beforeAll(async () => {
  app = await startTestApp();
});
afterAll(() => app.close());

describe('the route list', () => {
  it('names every route the API serves, once', () => {
    const stack = (app.app as unknown as { router: { stack: Layer[] } }).router.stack;
    const listed = ROUTES.map((r) => `${r.method} ${r.path}`);
    expect(new Set(listed).size).toBe(listed.length);
    expect(served(stack).sort()).toEqual(listed.sort());
  });

  it('is the one in the threat model (pnpm routes writes it)', () => {
    const file = path.resolve(import.meta.dirname, '../../../docs/security/threat-model.md');
    const doc = readFileSync(file, 'utf8');
    expect(withRouteTables(doc), 'run pnpm routes').toBe(doc);
  });

  it('names only limits that exist', () => {
    for (const r of ROUTES) if (r.limit) expect(LIMITS).toHaveProperty(r.limit);
  });

  it('matches what each route lets in', async () => {
    const viewer = (await app.login('viewer')).cookie;
    const researcher = (await app.login('researcher')).cookie;
    const admin = (await app.login('admin')).cookie;
    const cookieOf = { viewer, researcher, admin };
    for (const { method, path, access } of ROUTES) {
      const url = pathOf(path);
      const name = `${method} ${path}`;
      if (access === 'public') continue;
      // Nobody logged in: refused.
      expect((await app.request(method, url)).status, name).toBe(401);
      // A lower role: refused, before anything happens.
      if (access === 'researcher') {
        expect((await app.request(method, url, { cookie: viewer })).status, name).toBe(403);
      }
      if (access === 'admin') {
        expect((await app.request(method, url, { cookie: researcher })).status, name).toBe(403);
      }
      // Participants' routes take no researcher login, and researchers' routes no token.
      if (access === 'participant') {
        expect((await app.request(method, url, { cookie: researcher })).status, name).toBe(401);
        continue;
      }
      expect((await app.request(method, url, { token: 'not-a-token' })).status, name).toBe(401);
      // The role named is enough: the request gets past the check (to 400 or 404 here).
      const allowed = await app.request(method, url, { cookie: cookieOf[access] });
      expect([401, 403], name).not.toContain(allowed.status);
    }
  });
});
