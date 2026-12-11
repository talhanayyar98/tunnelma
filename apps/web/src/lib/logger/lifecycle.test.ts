import { sampleEvent, sampleIds } from '@tunnelma/shared/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { installStorage } from '../../test/storage';
import type { MemoryStorage } from '../../test/storage';
import { clearLastSeen, loadLastSeen, saveLastSeen, spill, takeSpill } from './lifecycle';

let storage: { local: MemoryStorage; session: MemoryStorage };

beforeEach(() => {
  storage = installStorage();
});

describe('the unload spill', () => {
  it('gives the events back once, after a reload', () => {
    const ids = sampleIds();
    const events = [sampleEvent('code.edit', ids), sampleEvent('page.state', ids)];
    const lastSeen = { t: 5_000, wallClockMs: 1_700_000_000_000 };
    expect(spill(ids.sessionId, events, lastSeen)).toBe(true);

    expect(takeSpill(ids.sessionId)).toEqual({ events, lastSeen });
    expect(takeSpill(ids.sessionId)).toEqual({ events: [], lastSeen: null });
  });

  it('drops events that do not pass the schema or belong to another session', () => {
    const ids = sampleIds();
    const good = sampleEvent('page.state', ids);
    const foreign = sampleEvent('page.state');
    storage.session.setItem(
      `tunnelma:spill:${ids.sessionId}`,
      JSON.stringify({ v: 1, events: [good, foreign, { type: 'x' }], lastSeen: null }),
    );
    expect(takeSpill(ids.sessionId).events).toEqual([good]);
  });

  it('ignores a spill it cannot read', () => {
    const { sessionId } = sampleIds();
    storage.session.setItem(`tunnelma:spill:${sessionId}`, '{not json');
    expect(takeSpill(sessionId)).toEqual({ events: [], lastSeen: null });
  });

  it('reports failure when storage is full', () => {
    const ids = sampleIds();
    storage.session.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    expect(spill(ids.sessionId, [sampleEvent('page.state', ids)], { t: 1, wallClockMs: 1 })).toBe(
      false,
    );
  });
});

describe('the saved clock position', () => {
  it('is kept per session until cleared', () => {
    const { sessionId } = sampleIds();
    expect(loadLastSeen(sessionId)).toBeNull();
    saveLastSeen(sessionId, { t: 42, wallClockMs: 1_000 });
    expect(loadLastSeen(sessionId)).toEqual({ t: 42, wallClockMs: 1_000 });
    clearLastSeen(sessionId);
    expect(loadLastSeen(sessionId)).toBeNull();
  });
});
