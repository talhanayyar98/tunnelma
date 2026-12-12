import 'fake-indexeddb/auto';

import { sampleEvent, sampleIds } from '@tunnelma/shared/testing';
import { describe, expect, it } from 'vitest';

import type { EventQueue } from './queue';
import { MemoryQueue, openIndexedDbQueue, openQueue } from './queue';

let dbCount = 0;

describe.each([
  [
    'IndexedDB',
    async (): Promise<EventQueue> => {
      const queue = await openIndexedDbQueue(`test-${String(dbCount++)}`);
      if (!queue) throw new Error('fake IndexedDB did not open');
      return queue;
    },
  ],
  ['memory', (): Promise<EventQueue> => Promise.resolve(new MemoryQueue())],
])('%s queue', (_name, open) => {
  it('keeps events per session, oldest first, until they are removed', async () => {
    const queue = await open();
    const a = sampleIds();
    const b = sampleIds();
    const e1 = sampleEvent('page.state', a);
    const e2 = sampleEvent('page.state', a);
    const e3 = sampleEvent('page.state', a);
    const other = sampleEvent('page.state', b);
    await queue.put([e3, other, e1]);
    await queue.put([e2]);

    expect(await queue.count(a.sessionId)).toBe(3);
    expect((await queue.peek(a.sessionId, 10)).map((e) => e.eventId)).toEqual(
      [e1, e2, e3].map((e) => e.eventId),
    );
    expect(await queue.peek(a.sessionId, 2)).toHaveLength(2);

    await queue.remove(a.sessionId, [e1.eventId, e3.eventId]);
    expect((await queue.peek(a.sessionId, 10)).map((e) => e.eventId)).toEqual([e2.eventId]);
    expect(await queue.count(b.sessionId)).toBe(1);
    queue.close();
  });

  it('clears one session and keeps the others', async () => {
    const queue = await open();
    const a = sampleIds();
    const b = sampleIds();
    await queue.put([sampleEvent('page.state', a), sampleEvent('page.state', a)]);
    await queue.put([sampleEvent('page.state', b)]);
    await queue.clear(a.sessionId);
    expect(await queue.count(a.sessionId)).toBe(0);
    expect(await queue.count(b.sessionId)).toBe(1);
    queue.close();
  });

  it('stores an event added twice only once', async () => {
    const queue = await open();
    const event = sampleEvent('code.run');
    await queue.put([event]);
    await queue.put([event]);
    expect(await queue.count(event.sessionId)).toBe(1);
    expect(await queue.peek(event.sessionId, 5)).toEqual([event]);
    queue.close();
  });
});

describe('openQueue', () => {
  it('uses IndexedDB when the browser has it', async () => {
    const queue = await openQueue(`test-${String(dbCount++)}`);
    expect(queue.kind).toBe('indexeddb');
    queue.close();
  });
});
