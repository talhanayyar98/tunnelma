/**
 * The rate limits at work (limits.ts): past a limit, 429 with Retry-After; one participant's or
 * researcher's count is not another's; and a class behind one address still gets in.
 */
import { ApiError, DEFAULT_CONSENT_TEXT, JoinResponse, StudyResponse } from '@tunnelma/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { LIMITS } from './limits';
import type { TestApp, TestResponse } from './test/app';
import { startTestApp } from './test/app';

// Each test has its own app, so one test's counts never reach another.
let app: TestApp;
beforeEach(async () => {
  app = await startTestApp();
});
afterEach(() => app.close());

const code = (body: unknown) => ApiError.parse(body).error.code;

/** 429 with the given code and a Retry-After within the limit's window. */
function expectLimited(res: TestResponse, errorCode: string, windowMs: number): void {
  expect([res.status, code(res.body)]).toEqual([429, errorCode]);
  const wait = Number(res.headers.get('retry-after'));
  expect(wait).toBeGreaterThan(0);
  expect(wait).toBeLessThanOrEqual(windowMs / 1000);
}

async function openStudy(cookie: string): Promise<string> {
  const taskSetId = await app.taskSet(cookie, ['py-loops']);
  const created = await app.request('POST', '/api/studies', {
    cookie,
    body: {
      title: 'Limits',
      mode: 'course',
      consentText: DEFAULT_CONSENT_TEXT,
      schedule: [{ title: 'Session 1', taskSetId, opensAt: null, minGapHours: null }],
    },
  });
  const { study } = StudyResponse.parse(created.body);
  const opened = await app.request('PATCH', `/api/studies/${study.id}`, {
    cookie,
    body: { status: 'active' },
  });
  expect(opened.status).toBe(200);
  return study.joinCode;
}

async function join(joinCode: string): Promise<string> {
  const res = await app.request('POST', '/api/participants', {
    body: { joinCode, consentVersion: 1, choices: {} },
  });
  expect(res.status).toBe(201);
  return JoinResponse.parse(res.body).token;
}

describe('where nobody is logged in', () => {
  it('lets a class of a hundred join from one address; only wrong codes count', async () => {
    const joinCode = await openStudy((await app.login()).cookie);
    for (let i = 0; i < 100; i += 1) await join(joinCode);

    for (let i = 0; i < LIMITS.codes.max; i += 1) {
      expect((await app.request('GET', '/api/join/WRONG1')).status).toBe(404);
    }
    // Then the address waits, even with the right code.
    const paused = await app.request('GET', `/api/join/${joinCode}`);
    expectLimited(paused, 'too_many_attempts', LIMITS.codes.windowMs);
  });

  it("counts failed logins per address and email, so one person's typos lock out nobody else", async () => {
    const [{ researcher: a }, { researcher: b }] = [await app.login(), await app.login()];
    const attempt = (email: string, password: string) =>
      app.request('POST', '/api/auth/login', { body: { email, password } });
    for (let i = 0; i < LIMITS.login.max; i += 1) {
      expect((await attempt(a.email, 'wrong')).status).toBe(401);
    }
    expectLimited(await attempt(a.email, 'wrong'), 'too_many_attempts', LIMITS.login.windowMs);
    expect((await attempt(b.email, 'wrong')).status).toBe(401);
  });
});

describe('per participant', () => {
  it('limits event uploads and the support poll, each participant on their own', async () => {
    const joinCode = await openStudy((await app.login()).cookie);
    const [a, b] = [await join(joinCode), await join(joinCode)];
    const upload = (token: string) =>
      app.request('POST', '/api/events', { token, body: { events: [] } });
    for (let i = 0; i < LIMITS.events.max; i += 1) expect((await upload(a)).status).not.toBe(429);
    expectLimited(await upload(a), 'too_many_requests', LIMITS.events.windowMs);
    expect((await upload(b)).status).not.toBe(429);

    const poll = (token: string) =>
      app.request('POST', '/api/sessions/X1/support', { token, body: { sessionMs: 0 } });
    for (let i = 0; i < LIMITS.support.max; i += 1) expect((await poll(a)).status).not.toBe(429);
    expectLimited(await poll(a), 'too_many_requests', LIMITS.support.windowMs);
    expect((await poll(b)).status).not.toBe(429);
  });
});

describe('per researcher', () => {
  it('limits exports and trying a hint, each researcher on their own', async () => {
    const [a, b] = [(await app.login()).cookie, (await app.login()).cookie];
    const exportOf = (cookie: string) => app.request('GET', '/api/studies/X1/export', { cookie });
    for (let i = 0; i < LIMITS.exports.max; i += 1) {
      expect((await exportOf(a)).status).not.toBe(429);
    }
    expectLimited(await exportOf(a), 'too_many_requests', LIMITS.exports.windowMs);
    expect((await exportOf(b)).status).not.toBe(429);

    const tryHint = (cookie: string) =>
      app.request('POST', '/api/studies/X1/llm/try', { cookie, body: {} });
    for (let i = 0; i < LIMITS.llmTry.max; i += 1) {
      expect((await tryHint(a)).status).not.toBe(429);
    }
    expectLimited(await tryHint(a), 'too_many_requests', LIMITS.llmTry.windowMs);
    expect((await tryHint(b)).status).not.toBe(429);
  });
});
