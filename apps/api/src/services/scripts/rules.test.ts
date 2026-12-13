import type { CollaborationConfig } from '@tunnelma/shared';
import { DEFAULT_COLLABORATION } from '@tunnelma/shared';
import { describe, expect, it } from 'vitest';

import type { Typed } from './rules';
import {
  emptyMemory,
  explainBeforeRun,
  nextDriver,
  remember,
  roleSwapDue,
  turnTaking,
} from './rules';

const A = 'p-a';
const B = 'p-b';
const C = 'p-c';

const shown: CollaborationConfig = {
  ...DEFAULT_COLLABORATION,
  roleSwap: { on: true, everyMin: 5 },
  explainBeforeRun: { show: true, cooldownSec: 180 },
  turnTaking: { show: true, windowSec: 300, share: 0.8, minChars: 200, cooldownSec: 300 },
};
const logOnly: CollaborationConfig = {
  ...shown,
  explainBeforeRun: { ...shown.explainBeforeRun, show: false },
  turnTaking: { ...shown.turnTaking, show: false },
};

const s = (seconds: number): number => seconds * 1000;

describe('explainBeforeRun', () => {
  it('prompts at the first run, then waits out its cooldown', () => {
    let memory = emptyMemory();
    const first = explainBeforeRun(shown, memory, s(10));
    expect(first).toMatchObject({ outcome: 'delivered', reason: 'A member pressed Run' });
    memory = remember(memory, first, s(10));

    const soon = explainBeforeRun(shown, memory, s(100));
    expect(soon.outcome).toBe('cooldown');
    // A trigger in the cooldown does not move it.
    memory = remember(memory, soon, s(100));
    expect(explainBeforeRun(shown, memory, s(190)).outcome).toBe('delivered');
  });

  it('only logs where students do not see it, with the same cooldown', () => {
    let memory = emptyMemory();
    const first = explainBeforeRun(logOnly, memory, 0);
    expect(first.outcome).toBe('logged_only');
    memory = remember(memory, first, 0);
    expect(explainBeforeRun(logOnly, memory, s(60)).outcome).toBe('cooldown');
  });
});

describe('turnTaking', () => {
  const typing = (entries: [number, string, number][]): Typed[] =>
    entries.map(([at, participantId, chars]) => ({ at: s(at), participantId, chars }));

  it('fires when one member typed more than the share, with enough typed', () => {
    const typed = typing([
      [10, A, 120],
      [20, B, 20],
      [30, A, 80],
    ]);
    const decision = turnTaking(shown, emptyMemory(), typed, [A, B], s(40));
    expect(decision).toMatchObject({
      outcome: 'delivered',
      reason: 'One member typed 91% of the code in the last 5 min',
      shares: [
        { participantId: A, share: 0.909 },
        { participantId: B, share: 0.091 },
      ],
    });
  });

  it('needs the minimum, more than the share, and two members still working', () => {
    expect(turnTaking(shown, emptyMemory(), typing([[10, A, 150]]), [A, B], s(20))).toBeNull();
    const even = typing([
      [10, A, 160],
      [20, B, 40],
    ]);
    // Exactly 80%: not more than the share.
    expect(turnTaking(shown, emptyMemory(), even, [A, B], s(30))).toBeNull();
    expect(turnTaking(shown, emptyMemory(), typing([[10, A, 300]]), [A], s(20))).toBeNull();
  });

  it('looks only at the window, and at typing after its own last trigger', () => {
    const typed = typing([
      [0, A, 300],
      [400, A, 100],
      [410, B, 5],
    ]);
    // At 410 s the first 300 characters are older than the 5-minute window.
    expect(turnTaking(shown, emptyMemory(), typed, [A, B], s(410))).toBeNull();

    const fired = turnTaking(shown, emptyMemory(), typed, [A, B], s(100));
    expect(fired?.outcome).toBe('delivered');
    const memory = fired ? remember(emptyMemory(), fired, s(100)) : emptyMemory();
    const later = typing([
      [0, A, 300],
      [150, A, 250],
    ]);
    // The 300 characters before the trigger are not used again; the 250 after it are.
    expect(turnTaking(shown, memory, later, [A, B], s(160))?.outcome).toBe('cooldown');
    expect(turnTaking(shown, memory, later.slice(0, 1), [A, B], s(160))).toBeNull();
  });

  it('only logs where students do not see it', () => {
    const typed = typing([[10, B, 250]]);
    expect(turnTaking(logOnly, emptyMemory(), typed, [A, B], s(20))?.outcome).toBe('logged_only');
  });
});

describe('roles', () => {
  it('rotate in joining order', () => {
    expect(nextDriver([A, B, C], A)).toBe(B);
    expect(nextDriver([A, B, C], C)).toBe(A);
    expect(nextDriver([A, B], null)).toBe(A);
    // The driver finished: the next of those still working.
    expect(nextDriver([B, C], A)).toBe(B);
    expect(nextDriver([], A)).toBeNull();
  });

  it('swap after the condition’s minutes, only where roles are on', () => {
    expect(roleSwapDue(shown, s(299))).toBe(false);
    expect(roleSwapDue(shown, s(300))).toBe(true);
    expect(roleSwapDue(DEFAULT_COLLABORATION, s(3_000))).toBe(false);
  });
});
