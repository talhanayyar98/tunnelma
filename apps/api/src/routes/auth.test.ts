import { ApiError, MeResponse } from '@tunnelma/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { TestApp } from '../test/app';
import { PASSWORD, startTestApp } from '../test/app';

let app: TestApp;
let clock = new Date('2026-12-11T10:00:00Z');
beforeAll(async () => {
  app = await startTestApp({ now: () => clock });
});
afterAll(() => app.close());

const code = (body: unknown) => ApiError.parse(body).error.code;

describe('researcher login', () => {
  it('sets an httpOnly, SameSite=Lax cookie that identifies the researcher', async () => {
    const { cookie, researcher } = await app.login('researcher');
    const me = await app.request('GET', '/api/auth/me', { cookie });
    expect(me.status).toBe(200);
    expect(MeResponse.parse(me.body).researcher.email).toBe(researcher.email);

    const res = await app.request('POST', '/api/auth/login', {
      body: { email: researcher.email.toUpperCase(), password: PASSWORD },
    });
    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Lax/i);
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const { researcher } = await app.login();
    const wrong = await app.request('POST', '/api/auth/login', {
      body: { email: researcher.email, password: 'wrong password' },
    });
    const unknown = await app.request('POST', '/api/auth/login', {
      body: { email: 'nobody@example.org', password: PASSWORD },
    });
    expect([wrong.status, unknown.status]).toEqual([401, 401]);
    expect(wrong.body).toEqual(unknown.body);
  });

  it('requires a login for /me and forgets it after logout', async () => {
    expect((await app.request('GET', '/api/auth/me')).status).toBe(401);
    const { cookie } = await app.login();
    expect((await app.request('POST', '/api/auth/logout', { cookie })).status).toBe(204);
    const after = await app.request('GET', '/api/auth/me', { cookie });
    expect(after.status).toBe(401);
    expect(code(after.body)).toBe('not_logged_in');
  });

  it('refuses disabled accounts, even with a live login', async () => {
    const { cookie, researcher } = await app.login();
    await app.database.collections.researchers.updateOne(
      { _id: researcher._id },
      { $set: { disabledAt: clock } },
    );
    expect((await app.request('GET', '/api/auth/me', { cookie })).status).toBe(401);
    const res = await app.request('POST', '/api/auth/login', {
      body: { email: researcher.email, password: PASSWORD },
    });
    expect(res.status).toBe(401);
  });

  it('expires logins after the configured hours', async () => {
    const { cookie } = await app.login();
    const saved = clock;
    clock = new Date(saved.getTime() + 13 * 3_600_000);
    try {
      expect((await app.request('GET', '/api/auth/me', { cookie })).status).toBe(401);
    } finally {
      clock = saved;
    }
  });

  it('blocks an email after 10 failed attempts', async () => {
    const { researcher } = await app.login();
    const attempt = (password: string) =>
      app.request('POST', '/api/auth/login', { body: { email: researcher.email, password } });
    for (let i = 0; i < 10; i += 1) expect((await attempt('wrong')).status).toBe(401);
    const blocked = await attempt(PASSWORD);
    expect(blocked.status).toBe(429);
    expect(code(blocked.body)).toBe('too_many_attempts');
  });

  it('rejects state-changing requests from other sites', async () => {
    const res = await app.request('POST', '/api/auth/logout', {
      headers: { 'sec-fetch-site': 'cross-site' },
    });
    expect(res.status).toBe(403);
    expect(code(res.body)).toBe('cross_site');
  });
});
