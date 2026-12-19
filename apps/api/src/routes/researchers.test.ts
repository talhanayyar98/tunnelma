/**
 * Accounts (ADR 0020): admins make them with one-time passwords, change roles, reset passwords
 * and deactivate; researchers change their own password. Every change is in the audit log.
 */
import {
  ApiError,
  AuditResponse,
  MeResponse,
  ResearcherAccountResponse,
  ResearcherListResponse,
} from '@tunnelma/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { LIMITS } from '../limits';
import type { TestApp } from '../test/app';
import { PASSWORD, startTestApp } from '../test/app';

let app: TestApp;
let admin: string;
beforeAll(async () => {
  app = await startTestApp();
  ({ cookie: admin } = await app.login('admin'));
});
afterAll(() => app.close());

const code = (body: unknown) => ApiError.parse(body).error.code;
const NEW_PASSWORD = 'a long new passphrase';

/** Logs in; returns the cookie, or the status when refused. */
async function logIn(email: string, password: string): Promise<string | number> {
  const res = await app.request('POST', '/api/auth/login', { body: { email, password } });
  if (res.status !== 200) return res.status;
  return (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
}

async function cookieOf(email: string, password: string): Promise<string> {
  const cookie = await logIn(email, password);
  if (typeof cookie !== 'string') throw new Error(`Login failed: ${String(cookie)}`);
  return cookie;
}

async function create(email: string, role = 'researcher') {
  const res = await app.request('POST', '/api/researchers', {
    cookie: admin,
    body: { email, name: `Account ${email}`, role },
  });
  expect(res.status).toBe(201);
  const body = ResearcherAccountResponse.parse(res.body);
  if (!body.oneTimePassword) throw new Error('No one-time password');
  return { researcher: body.researcher, password: body.oneTimePassword };
}

function changePassword(cookie: string, currentPassword: string, newPassword: string) {
  return app.request('POST', '/api/auth/password', {
    cookie,
    body: { currentPassword, newPassword },
  });
}

/** The audit actions about an account, sorted: entries in one millisecond have no order. */
async function actionsAbout(id: string): Promise<string[]> {
  const res = await app.request('GET', '/api/audit', { cookie: admin });
  return AuditResponse.parse(res.body)
    .entries.filter((e) => e.target.kind === 'researcher' && e.target.id === id)
    .map((e) => e.action)
    .sort();
}

describe('a new account', () => {
  it('gets a one-time password that must be replaced before anything else', async () => {
    const { researcher, password } = await create('new@example.org');
    expect(researcher).toMatchObject({ role: 'researcher', mustChangePassword: true });
    expect(password.length).toBeGreaterThanOrEqual(12);

    const cookie = await cookieOf('new@example.org', password);
    const me = await app.request('GET', '/api/auth/me', { cookie });
    expect(MeResponse.parse(me.body).researcher.mustChangePassword).toBe(true);
    const blocked = await app.request('GET', '/api/studies', { cookie });
    expect([blocked.status, code(blocked.body)]).toEqual([403, 'password_change_needed']);

    expect(code((await changePassword(cookie, 'wrong', NEW_PASSWORD)).body)).toBe('wrong_password');
    expect((await changePassword(cookie, password, 'short')).status).toBe(400);
    expect(code((await changePassword(cookie, password, password)).body)).toBe('same_password');
    const changed = await changePassword(cookie, password, NEW_PASSWORD);
    expect(changed.status).toBe(200);
    expect(MeResponse.parse(changed.body).researcher.mustChangePassword).toBe(false);
    expect((await app.request('GET', '/api/studies', { cookie })).status).toBe(200);
    expect(await logIn('new@example.org', password)).toBe(401);

    expect(await actionsAbout(researcher.id)).toEqual(
      ['researcher.create', 'researcher.password_change'].sort(),
    );
  });

  it('needs an email no other account has', async () => {
    await create('twice@example.org');
    const again = await app.request('POST', '/api/researchers', {
      cookie: admin,
      body: { email: 'Twice@Example.org', name: 'Again', role: 'viewer' },
    });
    expect([again.status, code(again.body)]).toEqual([409, 'email_taken']);
  });
});

describe('changing your own password', () => {
  it('logs you out everywhere else, but not here', async () => {
    const { researcher } = await app.login();
    const here = await cookieOf(researcher.email, PASSWORD);
    const there = await cookieOf(researcher.email, PASSWORD);
    expect((await changePassword(here, PASSWORD, NEW_PASSWORD)).status).toBe(200);
    expect((await app.request('GET', '/api/auth/me', { cookie: here })).status).toBe(200);
    expect((await app.request('GET', '/api/auth/me', { cookie: there })).status).toBe(401);
    expect(await logIn(researcher.email, PASSWORD)).toBe(401);
    expect(typeof (await logIn(researcher.email, NEW_PASSWORD))).toBe('string');
  });

  it('pauses after too many wrong current passwords', async () => {
    const { cookie } = await app.login();
    for (let i = 0; i < LIMITS.login.max; i += 1) {
      expect((await changePassword(cookie, 'wrong', NEW_PASSWORD)).status).toBe(400);
    }
    const paused = await changePassword(cookie, PASSWORD, NEW_PASSWORD);
    expect([paused.status, code(paused.body)]).toEqual([429, 'too_many_attempts']);
    expect(Number(paused.headers.get('retry-after'))).toBeGreaterThan(0);
  });
});

describe('admins', () => {
  it('change roles, reset passwords and deactivate, each logged', async () => {
    const { researcher, password } = await create('managed@example.org');
    let cookie = await cookieOf('managed@example.org', password);
    expect((await changePassword(cookie, password, NEW_PASSWORD)).status).toBe(200);
    const patch = (body: object) =>
      app.request('PATCH', `/api/researchers/${researcher.id}`, { cookie: admin, body });

    // A viewer may look but not change.
    expect(ResearcherAccountResponse.parse((await patch({ role: 'viewer' })).body)).toMatchObject({
      researcher: { role: 'viewer' },
      oneTimePassword: null,
    });
    expect((await app.request('POST', '/api/studies', { cookie, body: {} })).status).toBe(403);

    // A reset logs them out and gives a new one-time password.
    const reset = ResearcherAccountResponse.parse((await patch({ resetPassword: true })).body);
    expect(reset.researcher.mustChangePassword).toBe(true);
    expect((await app.request('GET', '/api/auth/me', { cookie })).status).toBe(401);
    expect(await logIn('managed@example.org', NEW_PASSWORD)).toBe(401);
    cookie = await cookieOf('managed@example.org', reset.oneTimePassword ?? '');

    // Deactivated: logged out, and no login until reactivated.
    expect((await patch({ disabled: true })).status).toBe(200);
    expect((await app.request('GET', '/api/auth/me', { cookie })).status).toBe(401);
    expect(await logIn('managed@example.org', reset.oneTimePassword ?? '')).toBe(401);
    expect((await patch({ disabled: false })).status).toBe(200);
    expect(typeof (await logIn('managed@example.org', reset.oneTimePassword ?? ''))).toBe('string');

    expect(await actionsAbout(researcher.id)).toEqual(
      [
        'researcher.create',
        'researcher.password_change',
        'researcher.role',
        'researcher.password_reset',
        'researcher.disable',
        'researcher.enable',
      ].sort(),
    );
  });

  it('cannot change their own account here', async () => {
    const me = MeResponse.parse((await app.request('GET', '/api/auth/me', { cookie: admin })).body);
    const res = await app.request('PATCH', `/api/researchers/${me.researcher.id}`, {
      cookie: admin,
      body: { role: 'viewer' },
    });
    expect([res.status, code(res.body)]).toEqual([409, 'own_account']);
  });

  it('list every account, without password hashes', async () => {
    const res = await app.request('GET', '/api/researchers', { cookie: admin });
    const { researchers } = ResearcherListResponse.parse(res.body);
    expect(researchers.length).toBeGreaterThan(1);
    expect(JSON.stringify(res.body)).not.toContain('scrypt');
  });
});
