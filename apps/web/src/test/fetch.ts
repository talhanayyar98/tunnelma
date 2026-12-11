/** A fake `fetch` for the event endpoints, recording what the page sent. */
import type { ClientEvent, EventBatchResponse } from '@tunnelma/shared';

export interface Sent {
  events: ClientEvent[];
  keepalive: boolean;
}

export type Answer = number | ((events: ClientEvent[]) => Response) | 'network';

/** Answers `POST /api/events` with the given answers in turn (then 200), `GET /api/time` with `serverTime`. */
export interface FakeEventServer {
  fetch: typeof fetch;
  sent: Sent[];
}

export function fakeEventServer(
  answers: Answer[] = [],
  serverTime = () => Date.now(),
): FakeEventServer {
  const sent: Sent[] = [];
  const fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.endsWith('/api/time'))
      return Promise.resolve(Response.json({ serverTime: serverTime() }));
    const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as {
      events: ClientEvent[];
    };
    sent.push({ events: body.events, keepalive: init?.keepalive ?? false });
    const answer = answers.shift() ?? 200;
    if (answer === 'network') return Promise.reject(new TypeError('Failed to fetch'));
    if (typeof answer === 'function') return Promise.resolve(answer(body.events));
    if (answer !== 200) {
      return Promise.resolve(
        Response.json({ error: { code: 'x', message: 'x' } }, { status: answer }),
      );
    }
    return Promise.resolve(Response.json(accepted(body.events)));
  };
  return { fetch, sent };
}

export function accepted(events: ClientEvent[]): EventBatchResponse {
  return {
    results: events.map((e) => ({ eventId: e.eventId, status: 'accepted' as const })),
    accepted: events.length,
    duplicates: 0,
    rejected: 0,
  };
}
