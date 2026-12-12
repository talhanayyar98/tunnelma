import { describe, expect, it } from 'vitest';

import type { WaitingEntry } from './waiting-room';
import { WaitingRoom, waitingKey } from './waiting-room';

const key = (overrides: Partial<Parameters<typeof waitingKey>[0]> = {}): string =>
  waitingKey({
    studyId: 's',
    conditionId: 'c',
    index: 1,
    tasks: [{ id: 'py-loops', version: 'aaaaaaaaaaaa' }],
    team: null,
    isTest: false,
    ...overrides,
  });

const entry = (id: string, since: number, k = key(), size = 2): WaitingEntry => ({
  sessionId: `session-${id}`,
  participantId: id,
  key: k,
  size,
  since,
});

describe('waitingKey', () => {
  it('keeps apart conditions, sessions, task versions, teams and test participants', () => {
    const base = key();
    expect(
      new Set([
        base,
        key({ conditionId: 'd' }),
        key({ index: 2 }),
        key({ tasks: [{ id: 'py-loops', version: 'bbbbbbbbbbbb' }] }),
        key({ team: 3 }),
        key({ isTest: true }),
      ]).size,
    ).toBe(6);
  });
});

describe('WaitingRoom', () => {
  it('forms a group of exactly the group size, earliest first', () => {
    const room = new WaitingRoom();
    expect(room.add(entry('b', 20, key(), 3))).toBeNull();
    expect(room.add(entry('a', 10, key(), 3))).toBeNull();
    const group = room.add(entry('c', 30, key(), 3));
    expect(group?.map((e) => e.participantId)).toEqual(['a', 'b', 'c']);
    expect(room.all()).toEqual([]);
  });

  it('only groups participants with the same key', () => {
    const room = new WaitingRoom();
    expect(room.add(entry('a', 1))).toBeNull();
    expect(room.add(entry('b', 2, key({ team: 2 })))).toBeNull();
    expect(room.add(entry('c', 3))?.map((e) => e.participantId)).toEqual(['a', 'c']);
    expect(room.all().map((e) => e.participantId)).toEqual(['b']);
  });

  it('never counts a participant twice when they reconnect', () => {
    const room = new WaitingRoom();
    expect(room.add(entry('a', 1))).toBeNull();
    expect(room.add(entry('a', 1))).toBeNull();
    expect(room.entries(key())).toHaveLength(1);
  });

  it('lets a participant leave', () => {
    const room = new WaitingRoom();
    room.add(entry('a', 1));
    expect(room.remove('session-a')).toBe(key());
    expect(room.remove('session-a')).toBeNull();
    expect(room.add(entry('b', 2))).toBeNull();
  });
});
