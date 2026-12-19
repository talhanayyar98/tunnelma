import { newId } from '@tunnelma/shared';
import { describe, expect, it } from 'vitest';

import { Ledger } from './ledger';
import { checkExport } from './verify';

const STUDY = newId();
const SESSION = newId();
const PAGE = newId();
const T = Date.parse('2026-12-19T10:00:00.000Z');

function line(event: Record<string, unknown>): string {
  return JSON.stringify({ sessionId: SESSION, payload: {}, ...event });
}

describe('Ledger', () => {
  it('counts what the server said about each event', () => {
    const ledger = new Ledger();
    const [a, b, c] = [newId(), newId(), newId()];
    for (const id of [a, b, c]) ledger.log(id, { at: T, type: 'page.state', studyId: STUDY });
    ledger.answer(
      [
        { eventId: a, status: 'accepted' },
        { eventId: b, status: 'duplicate' },
        { eventId: c, status: 'rejected', reason: 'invalid', details: 'payload.state' },
      ],
      false,
      T + 500,
    );
    ledger.answer([{ eventId: a, status: 'duplicate' }], true, T + 600);

    expect([...ledger.accepted]).toEqual([a, b]);
    expect(ledger.logged.get(a)?.sentAt).toBe(T + 500);
    // Its first answer was lost: the server had it already, but when it was sent is unknown.
    expect(ledger.logged.get(b)?.sentAt).toBeUndefined();
    expect(ledger.firstDuplicates).toBe(1);
    expect(Object.fromEntries(ledger.rejected)).toEqual({
      'page.state: invalid (payload.state)': 1,
    });
    expect(ledger.resent).toEqual({ duplicate: 1, accepted: 0 });
  });
});

describe('checkExport', () => {
  it('finds lost, unknown and repeated events, and the delays', () => {
    const ledger = new Ledger();
    const [stored, lost, unanswered, unknown] = [newId(), newId(), newId(), newId()];
    for (const id of [stored, lost, unanswered]) {
      ledger.log(id, { at: T, type: 'page.state', studyId: STUDY });
    }
    ledger.answer(
      [
        { eventId: stored, status: 'accepted' },
        { eventId: lost, status: 'accepted' },
      ],
      false,
      T + 1_000,
    );
    // An event of another study is not looked for in this one's export.
    const elsewhere = newId();
    ledger.log(elsewhere, { at: T, type: 'page.state', studyId: newId() });
    ledger.answer([{ eventId: elsewhere, status: 'accepted' }], false, T);

    const jsonl = [
      line({
        eventId: stored,
        type: 'page.state',
        source: 'client',
        pageLoadId: PAGE,
        seq: 1,
        // The server's clock is 100 ms ahead.
        serverTs: new Date(T + 1_150).toISOString(),
      }),
      line({
        eventId: unanswered,
        type: 'page.state',
        source: 'client',
        pageLoadId: PAGE,
        seq: 2,
        serverTs: new Date(T + 3_100).toISOString(),
      }),
      line({
        eventId: unknown,
        type: 'page.state',
        source: 'client',
        pageLoadId: PAGE,
        seq: 2,
        serverTs: new Date(T).toISOString(),
      }),
      line({
        eventId: newId(),
        type: 'group.presence',
        source: 'server',
        payload: { online: true },
        serverTs: new Date(T).toISOString(),
      }),
      line({
        eventId: newId(),
        type: 'group.presence',
        source: 'server',
        payload: { online: true },
        serverTs: new Date(T).toISOString(),
      }),
      '',
    ].join('\n');

    const check = checkExport(jsonl, ledger, STUDY, 100, 2_048);

    expect(check).toMatchObject({
      exportBytes: 2_048,
      sessions: 1,
      events: 5,
      fromStudents: 3,
      fromServer: 2,
      lost: 1,
      storedWithoutAnswer: 1,
      unknown: 1,
      repeatedSeq: 1,
      repeatedServer: 1,
      serverTypes: { 'group.presence': 2 },
    });
    expect(check.loggedToStored).toMatchObject({ count: 2, p50: 1_050, max: 3_000 });
    expect(check.sentToStored).toMatchObject({ count: 1, p50: 50 });
  });
});
