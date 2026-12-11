import type { ClientEvent } from '@tunnelma/shared';
import { sampleEvent, sampleIds } from '@tunnelma/shared/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { accepted, fakeEventServer } from '../../test/fetch';
import type { Answer } from '../../test/fetch';
import { MemoryQueue } from './queue';
import type { UploaderOptions } from './uploader';
import { KEEPALIVE_BYTES, takeBatch, Uploader } from './uploader';

afterEach(() => {
  vi.useRealTimers();
});

async function setup(
  count: number,
  answers: Answer[] = [],
  options: Partial<UploaderOptions> = {},
) {
  const ids = sampleIds();
  const queue = new MemoryQueue();
  const events = Array.from({ length: count }, (_, i) => sampleEvent('page.state', ids, i));
  await queue.put(events);
  const server = fakeEventServer(answers);
  const states: string[] = [];
  const uploader = new Uploader({
    queue,
    sessionId: ids.sessionId,
    token: 't'.repeat(43),
    fetch: server.fetch,
    onState: (s) => states.push(s),
    ...options,
  });
  return { ids, queue, events, server, uploader, states };
}

describe('Uploader', () => {
  it('sends in batches of 50 and removes what the server answered for', async () => {
    const { ids, queue, server, uploader } = await setup(120);
    expect(await uploader.flush()).toBe('empty');
    expect(server.sent.map((s) => s.events.length)).toEqual([50, 50, 20]);
    expect(await queue.count(ids.sessionId)).toBe(0);
  });

  it('sends the participant token', async () => {
    const queue = new MemoryQueue();
    const event = sampleEvent('page.state');
    await queue.put([event]);
    const fetch = vi.fn((_url: RequestInfo | URL, _init?: RequestInit) =>
      Promise.resolve(Response.json(accepted([event]))),
    );
    await new Uploader({ queue, sessionId: event.sessionId, token: 'abc', fetch }).flush();
    expect(fetch.mock.calls[0]?.[1]?.headers).toMatchObject({ authorization: 'Bearer abc' });
  });

  it.each<[string, Answer]>([
    ['a network error', 'network'],
    ['503', 503],
    ['429', 429],
    ['408', 408],
  ])('keeps the events and waits before retrying after %s', async (_label, answer) => {
    vi.useFakeTimers();
    const { ids, queue, server, uploader, states } = await setup(3, [answer, answer]);
    expect(await uploader.flush()).toBe('retry');
    expect(await queue.count(ids.sessionId)).toBe(3);
    expect(states).toEqual(['retrying']);

    uploader.nudge(); // within the 1 s delay: nothing is sent
    await vi.advanceTimersByTimeAsync(0);
    expect(server.sent).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(1_000);
    uploader.nudge();
    await vi.advanceTimersByTimeAsync(0);
    expect(server.sent).toHaveLength(2); // failed again: the delay doubles

    await vi.advanceTimersByTimeAsync(1_000);
    uploader.nudge();
    await vi.advanceTimersByTimeAsync(0);
    expect(server.sent).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(1_000);
    uploader.nudge();
    await vi.advanceTimersByTimeAsync(0);
    expect(server.sent).toHaveLength(3);
    expect(await queue.count(ids.sessionId)).toBe(0);
    expect(states).toEqual(['retrying', 'ok']);
  });

  it('drops a batch the server refuses outright, so later events are not held up', async () => {
    const onRejected = vi.fn();
    const { ids, queue, server, uploader } = await setup(3, [400], { onRejected });
    expect(await uploader.flush()).toBe('empty');
    expect(server.sent).toHaveLength(1);
    expect(await queue.count(ids.sessionId)).toBe(0);
    expect(onRejected).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ status: 'rejected', details: 'HTTP 400' }),
      ]),
    );
  });

  it('reports events the server rejected one by one', async () => {
    const onRejected = vi.fn();
    const answer = (events: ClientEvent[]) =>
      Response.json({
        results: events.map((e, i) =>
          i === 0
            ? { eventId: e.eventId, status: 'rejected', reason: 'invalid' }
            : { eventId: e.eventId, status: 'duplicate' },
        ),
        accepted: 0,
        duplicates: events.length - 1,
        rejected: 1,
      });
    const { ids, queue, uploader } = await setup(2, [answer], { onRejected });
    await uploader.flush();
    expect(await queue.count(ids.sessionId)).toBe(0);
    expect(onRejected).toHaveBeenCalledWith([expect.objectContaining({ reason: 'invalid' })]);
  });

  it.each([401, 410])('stops for good after %i', async (status) => {
    const { ids, queue, server, uploader, states } = await setup(2, [status]);
    expect(await uploader.flush()).toBe('stopped');
    expect(await uploader.flush()).toBe('stopped');
    expect(server.sent).toHaveLength(1);
    expect(await queue.count(ids.sessionId)).toBe(2);
    expect(states).toEqual(['stopped']);
  });

  it('treats an answer that covers none of the events as a failure', async () => {
    const empty = () => Response.json({ results: [], accepted: 0, duplicates: 0, rejected: 0 });
    const { uploader } = await setup(2, [empty]);
    expect(await uploader.flush()).toBe('retry');
  });

  it('sends one small keepalive batch while the page closes', async () => {
    const { server, uploader } = await setup(500);
    expect(await uploader.flush({ keepalive: true })).toBe('sent');
    expect(server.sent).toHaveLength(1);
    const [first] = server.sent;
    expect(first?.keepalive).toBe(true);
    expect(JSON.stringify({ events: first?.events }).length).toBeLessThanOrEqual(KEEPALIVE_BYTES);
  });

  it('drains everything at the end, retrying through failures', async () => {
    vi.useFakeTimers();
    const { ids, queue, uploader } = await setup(60, ['network', 503]);
    const drained = uploader.drain(20_000);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await drained).toBe(true);
    expect(await queue.count(ids.sessionId)).toBe(0);
  });

  it('gives up draining at the deadline', async () => {
    vi.useFakeTimers();
    const { uploader } = await setup(1, Array<Answer>(50).fill('network'));
    const drained = uploader.drain(5_000);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await drained).toBe(false);
  });
});

describe('takeBatch', () => {
  it('takes events up to the byte limit, but always at least one', () => {
    const ids = sampleIds();
    const events = Array.from({ length: 10 }, () => sampleEvent('code.snapshot', ids));
    const size = JSON.stringify(events[0]).length;
    expect(takeBatch(events, 3 * size + 50).batch).toHaveLength(3);
    expect(takeBatch(events, 10).batch).toHaveLength(1);
  });
});
