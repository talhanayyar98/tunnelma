import 'fake-indexeddb/auto';

import { DEFAULT_CHECKIN_ITEMS, SCHEMA_VERSION } from '@tunnelma/shared';
import { sampleEvent, sampleIds } from '@tunnelma/shared/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeEventServer } from '../../test/fetch';
import type { Answer } from '../../test/fetch';
import { installStorage } from '../../test/storage';
import type { TimeSource } from './clock';
import { loadLastSeen, saveLastSeen, spill } from './lifecycle';
import { Logger } from './logger';
import type { EventQueue } from './queue';
import { MemoryQueue, openIndexedDbQueue } from './queue';

const STARTED = Date.parse('2026-12-11T10:00:00.000Z');

function fakeTime(wall = STARTED) {
  const time = { perf: 100, wall };
  const src: TimeSource = { now: () => time.perf, wallNow: () => time.wall };
  return {
    src,
    advance(ms: number) {
      time.perf += ms;
      time.wall += ms;
    },
  };
}

async function open(
  options: {
    queue?: EventQueue;
    answers?: Answer[];
    wall?: number;
    ids?: ReturnType<typeof sampleIds>;
  } = {},
) {
  const ids = options.ids ?? sampleIds();
  const time = fakeTime(options.wall);
  const server = fakeEventServer(options.answers);
  const queue = options.queue ?? new MemoryQueue();
  const logger = await Logger.open({
    identity: ids,
    token: 't'.repeat(43),
    startedAt: new Date(STARTED).toISOString(),
    queue,
    fetch: server.fetch,
    time: time.src,
    live: false,
  });
  return { ids, time, server, queue, logger };
}

async function idbQueue(name: string): Promise<EventQueue> {
  const queue = await openIndexedDbQueue(name);
  if (!queue) throw new Error('fake IndexedDB did not open');
  return queue;
}

beforeEach(() => {
  installStorage();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Logger', () => {
  it('stamps events with ids, times and the session, and queues them', async () => {
    const { ids, time, queue, logger } = await open();
    time.advance(1_500);
    const id = logger.log('editor.focus', { taskId: 'py-loops', focused: true });
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    await logger.settled();
    const [event] = await queue.peek(ids.sessionId, 10);
    expect(event).toMatchObject({
      eventId: id,
      schemaVersion: SCHEMA_VERSION,
      ...ids,
      seq: 1,
      type: 'editor.focus',
      clientTs: '2026-12-11T10:00:01.500Z',
      clientMono: 1_500,
      payload: { taskId: 'py-loops', focused: true },
    });
    expect(event).not.toHaveProperty('clockOffsetMs');
    logger.close();
  });

  it('refuses events that do not match the schema', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { ids, queue, logger } = await open();
    expect(
      logger.log('checkin.response', {
        checkinId: ids.sessionId,
        outcome: 'answered',
        itemId: 'Not A Slug',
        rtMs: 5,
      }),
    ).toBeNull();
    await logger.settled();
    expect(await queue.count(ids.sessionId)).toBe(0);
    expect(error).toHaveBeenCalledOnce();
    // A refused event takes no number, so the numbers show no gap.
    logger.log('editor.focus', { taskId: 'py-loops', focused: true });
    await logger.settled();
    expect((await queue.peek(ids.sessionId, 10))[0]?.seq).toBe(1);
    logger.close();
  });

  it('numbers events within the page load, and a new page load starts again', async () => {
    const first = await open();
    for (const focused of [true, false, true]) {
      first.logger.log('editor.focus', { taskId: 'py-loops', focused });
    }
    await first.logger.settled();
    const events = await first.queue.peek(first.ids.sessionId, 10);
    expect(events.map((e) => e.seq)).toEqual([1, 2, 3]);
    expect(new Set(events.map((e) => e.pageLoadId)).size).toBe(1);
    first.logger.close();

    const second = await open();
    second.logger.log('editor.focus', { taskId: 'py-loops', focused: true });
    await second.logger.settled();
    const [next] = await second.queue.peek(second.ids.sessionId, 10);
    expect(next?.seq).toBe(1);
    expect(next?.pageLoadId).not.toBe(events[0]?.pageLoadId);
    second.logger.close();
  });

  it('sends what is queued and empties the queue', async () => {
    const { ids, server, queue, logger } = await open();
    for (const item of DEFAULT_CHECKIN_ITEMS) {
      logger.log('page.state', { state: item.id === 'bored' ? 'hidden' : 'visible' });
    }
    await logger.flush();
    expect(server.sent).toHaveLength(1);
    expect(server.sent[0]?.events).toHaveLength(DEFAULT_CHECKIN_ITEMS.length);
    expect(await queue.count(ids.sessionId)).toBe(0);
    logger.close();
  });

  it('discards the session’s events, sent or not, and stops', async () => {
    const queue = await idbQueue('discard');
    const { ids, server, logger } = await open({ queue });
    logger.log('page.state', { state: 'hidden' });
    await logger.settled();
    saveLastSeen(ids.sessionId, { t: 5, wallClockMs: STARTED + 5 });
    await logger.discard();
    logger.log('page.state', { state: 'visible' });
    expect(loadLastSeen(ids.sessionId)).toBeNull();
    const reopened = await idbQueue('discard');
    expect(await reopened.count(ids.sessionId)).toBe(0);
    reopened.close();
    expect(server.sent).toHaveLength(0);
  });

  it('places a fresh session clock at the time since the session started', async () => {
    const { logger } = await open({ wall: STARTED + 2_000 });
    expect(logger.now()).toBe(2_000);
    logger.close();
  });

  it('continues the clock and recovers spilled events after a reload', async () => {
    const ids = sampleIds();
    const lost = sampleEvent('code.edit', ids, 9_000);
    spill(ids.sessionId, [lost], { t: 9_500, wallClockMs: STARTED + 9_500 });

    const { queue, logger } = await open({ ids, wall: STARTED + 12_000 });
    expect(logger.now()).toBe(12_000);
    expect(await queue.peek(ids.sessionId, 10)).toEqual([lost]);
    logger.close();
  });

  it('keeps unsent events in IndexedDB for the next page load', async () => {
    const ids = sampleIds();
    const db = `logger-${ids.sessionId}`;
    const first = await open({
      ids,
      queue: await idbQueue(db),
      answers: ['network'],
    });
    first.logger.log('page.state', { state: 'offline' });
    await first.logger.flush();
    first.logger.close();
    await new Promise((resolve) => setTimeout(resolve, 10));

    const second = await open({ ids, queue: await idbQueue(db) });
    expect(second.queue.kind).toBe('indexeddb');
    expect(await second.queue.count(ids.sessionId)).toBe(1);
    await second.logger.flush();
    expect(second.server.sent[0]?.events[0]?.payload).toEqual({ state: 'offline' });
    second.logger.close();
  });

  it('sends everything at the end and forgets the clock position', async () => {
    const { ids, queue, logger } = await open({ answers: [503] });
    logger.log('session.end', { reason: 'finished' });
    saveLastSeen(ids.sessionId, { t: 1_000, wallClockMs: STARTED + 1_000 });
    expect(await logger.finish(5_000)).toBe(true);
    expect(await queue.count(ids.sessionId)).toBe(0);
    expect(loadLastSeen(ids.sessionId)).toBeNull();
    expect(logger.log('page.state', { state: 'visible' })).toBeNull();
  });
});
