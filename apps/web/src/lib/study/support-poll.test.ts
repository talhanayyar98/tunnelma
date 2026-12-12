import type { HintShownPayload } from '@tunnelma/shared';
import { describe, expect, it } from 'vitest';

import { ApiRequestError } from '../api';
import { SupportPoller } from './support-poll';

function setup(answer: (sessionMs: number) => Promise<HintShownPayload[]>, visible = true) {
  const calls: string[] = [];
  const got: HintShownPayload[][] = [];
  const poller = new SupportPoller({
    sessionId: 's1',
    token: 't',
    logger: {
      flush: () => {
        calls.push('flush');
        return Promise.resolve();
      },
      now: () => 42_000,
    },
    onHints: (hints) => got.push(hints),
    isVisible: () => visible,
    request: (sessionMs) => {
      calls.push(`poll ${String(sessionMs)}`);
      return answer(sessionMs);
    },
  });
  return { poller, calls, got };
}

describe('SupportPoller', () => {
  it('sends the events first, then asks with the session time', async () => {
    const { poller, calls, got } = setup(() => Promise.resolve([]));
    await poller.poll();
    expect(calls).toEqual(['flush', 'poll 42000']);
    expect(got).toEqual([[]]);
  });

  it('does not ask while the page is hidden', async () => {
    const { poller, calls } = setup(() => Promise.resolve([]), false);
    await poller.poll();
    expect(calls).toEqual([]);
  });

  it('tries again after a network error, and stops once the session has ended', async () => {
    let error: Error = new TypeError('Failed to fetch');
    const { poller, calls } = setup(() => Promise.reject(error));
    await poller.poll();
    error = new ApiRequestError(409, 'session_ended', 'This session has ended.');
    await poller.poll();
    await poller.poll();
    expect(calls.filter((c) => c.startsWith('poll'))).toHaveLength(2);
  });
});
