import { describe, expect, it } from 'vitest';

import { connectionState } from './health';

const healthy = { status: 'ok', database: 'up', time: '2026-12-11T10:00:00.000Z' };

describe('connectionState', () => {
  it('is ok when the API and database answer', () => {
    expect(connectionState({ ok: true, body: healthy })).toEqual({ kind: 'ok' });
  });

  it('is degraded when the database is down', () => {
    const body = { ...healthy, status: 'degraded', database: 'down' };
    expect(connectionState({ ok: true, body })).toEqual({ kind: 'degraded' });
  });

  it('is unreachable without an answer, on an error status, or on an unexpected body', () => {
    expect(connectionState(null)).toEqual({ kind: 'unreachable' });
    expect(connectionState({ ok: false, body: healthy })).toEqual({ kind: 'unreachable' });
    expect(connectionState({ ok: true, body: '<html>' })).toEqual({ kind: 'unreachable' });
  });
});
