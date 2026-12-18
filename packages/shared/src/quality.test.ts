import { describe, expect, it } from 'vitest';

import type { QualityEvent, QualitySession } from './quality';
import { sessionQuality } from './quality';

const S = 1000;
const LOAD_A = '01938f7e-8c1a-7b3e-9f2a-000000000001';
const LOAD_B = '01938f7e-8c1a-7b3e-9f2a-000000000002';
const START = Date.parse('2026-12-11T10:00:00.000Z');

const session: QualitySession = {
  sessionId: '01938f7e-8c1a-7b3e-9f2a-1c2d3e4f5a6b',
  participantCode: 'P001',
  index: 1,
  attempt: 1,
  status: 'ended',
  rejectedEvents: 0,
  consentWithdrawn: false,
  groupState: null,
};

/** An event from the browser, stored `delay` ms after it happened. */
function ev(
  t: number,
  type: string,
  load: string,
  seq: number,
  extra: Partial<QualityEvent> = {},
  delay = 200,
): QualityEvent {
  return {
    type,
    clientMono: t,
    clientMs: START + t,
    serverMs: START + t + delay,
    source: 'client',
    pageLoadId: load,
    seq,
    ...extra,
  };
}

describe('sessionQuality', () => {
  it('counts expected events from the numbering, page loads and clock sync', () => {
    const q = sessionQuality(session, [
      ev(0, 'clock.sync', LOAD_A, 1, { estimateMs: 40 }),
      ev(30 * S, 'code.edit', LOAD_A, 2),
      // seq 3 was lost
      ev(60 * S, 'clock.sync', LOAD_A, 4, { estimateMs: 60 }),
      ev(70 * S, 'checkin.shown', LOAD_A, 5),
      ev(75 * S, 'checkin.response', LOAD_A, 6, { outcome: 'answered' }),
      // a reload
      ev(90 * S, 'clock.sync', LOAD_B, 1, { estimateMs: 50 }),
      ev(100 * S, 'code.run', LOAD_B, 2),
    ]);
    expect(q).toMatchObject({
      received: 7,
      expected: 8,
      coverage: 0.875,
      pageLoads: 2,
      clockOffsetMs: 50,
      clockSpreadMs: 20,
      uploadDelayMedianMs: 200,
      checkinsShown: 1,
      checkinsAnswered: 1,
      consent: 'given',
    });
    // The 15 s between the two page loads count as hidden, not as silence.
    expect(q.hiddenMs).toBe(15 * S);
    expect(q.longestSilenceMs).toBe(30 * S);
    expect(q.flags).toEqual(['events_lost']);
  });

  it('leaves hidden and offline time out of silences, and flags long ones', () => {
    const q = sessionQuality({ ...session, rejectedEvents: 2 }, [
      ev(0, 'clock.sync', LOAD_A, 1, { estimateMs: 0 }),
      ev(10 * S, 'page.state', LOAD_A, 2, { state: 'hidden' }),
      ev(600 * S, 'page.state', LOAD_A, 3, { state: 'visible' }),
      ev(610 * S, 'page.state', LOAD_A, 4, { state: 'offline' }),
      ev(900 * S, 'page.state', LOAD_A, 5, { state: 'online' }, 120 * S),
      ev(1200 * S, 'code.edit', LOAD_A, 6),
    ]);
    expect(q.hiddenMs).toBe(590 * S);
    expect(q.offlineMs).toBe(290 * S);
    expect(q.longestSilenceMs).toBe(300 * S);
    expect(q.uploadDelayMaxMs).toBe(120 * S);
    expect(q.flags).toEqual(['events_rejected', 'long_silence', 'late_uploads']);
  });

  it('does not count events still on their way in a running session as lost', () => {
    const events = [ev(0, 'code.edit', LOAD_A, 1), ev(S, 'code.edit', LOAD_A, 3)];
    expect(sessionQuality({ ...session, status: 'active' }, events).flags).toEqual([]);
    expect(sessionQuality(session, events).flags).toEqual(['events_lost', 'no_clock_sync']);
  });

  it('adds up the time a group member was not connected to the group', () => {
    const presence = (t: number, state: string, seq: number): QualityEvent =>
      ev(t, 'group.presence', LOAD_A, seq, { source: 'server', state });
    const events = [
      presence(0, 'online', 1),
      presence(60 * S, 'offline', 2),
      presence(90 * S, 'online', 3),
      presence(200 * S, 'offline', 4),
      ev(230 * S, 'clock.sync', LOAD_A, 5, { estimateMs: 3 }),
    ];
    const grouped = sessionQuality({ ...session, groupState: 'grouped' }, events);
    expect(grouped.apartMs).toBe(60 * S);
    expect(sessionQuality(session, events).apartMs).toBeNull();
  });

  it('flags a group session that started alone', () => {
    const alone = sessionQuality({ ...session, groupState: 'alone' }, []);
    expect(alone.flags).toEqual(['started_alone']);
    expect(alone.apartMs).toBeNull();
  });

  it('handles a session without events', () => {
    expect(sessionQuality(session, [])).toMatchObject({
      received: 0,
      expected: null,
      coverage: null,
      clockOffsetMs: null,
      uploadDelayMedianMs: null,
      signals: { face: null, mouse: null },
      flags: [],
    });
  });

  it('measures how much of the task time the lab signal windows cover', () => {
    const face = (t: number, faceShare: number) =>
      ev(t, 'signal.face', LOAD_A, 0, { windowMs: 5 * S, frames: 50, faceShare });
    const mouse = (t: number) => ev(t, 'signal.mouse', LOAD_A, 0, { windowMs: 5 * S });
    const events = [
      ev(0, 'session.start', LOAD_A, 1),
      // The camera check: no windows yet, and none counted before the tasks.
      ev(10 * S, 'task.open', LOAD_A, 2),
      ...[15, 20, 25, 30].map((t) => face(t * S, t === 30 ? 0.5 : 1)),
      ...[15, 20, 25, 30, 35, 40, 45, 50].map((t) => mouse(t * S)),
      ev(50 * S, 'session.end', LOAD_A, 3),
    ];
    const q = sessionQuality({ ...session, signals: { face: true, mouse: true } }, events);
    expect(q.signals).toEqual({
      face: { windows: 4, coverage: 0.5, faceShare: 0.875 },
      mouse: { windows: 8, coverage: 1, faceShare: null },
    });
    expect(q.flags).toContain('signals_missing');

    // The camera never started: no windows, still measured, because the session records it.
    const none = sessionQuality({ ...session, signals: { face: true, mouse: false } }, [
      events[0] ?? ev(0, 'session.start', LOAD_A, 1),
      ev(10 * S, 'task.open', LOAD_A, 2),
      ev(70 * S, 'session.end', LOAD_A, 3),
    ]);
    expect(none.signals).toEqual({
      face: { windows: 0, coverage: 0, faceShare: null },
      mouse: null,
    });
    expect(none.flags).toContain('signals_missing');

    // Without the session's signals (the session page), the windows that arrived say which.
    expect(
      sessionQuality(
        session,
        events.filter((e) => e.type !== 'signal.face'),
      ).signals,
    ).toEqual({ face: null, mouse: { windows: 8, coverage: 1, faceShare: null } });
  });
});
