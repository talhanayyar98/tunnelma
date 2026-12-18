import { describe, expect, it, vi } from 'vitest';

import type { EstimateRequest } from './client';
import { httpMlService, MlError, noMlService } from './client';

const REPLY = {
  model: { id: 'course-v1', version: '3808ddf258c5', synthetic: true },
  state: 'struggling',
  probability: 0.81,
};
const REQUEST: EstimateRequest = {
  model: 'course-v1',
  mode: 'course',
  features: { failedRuns5m: 3, minutesOnTask: 4 },
};

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function serviceWith(reply: () => Promise<Response>) {
  const fetch = vi.fn<typeof globalThis.fetch>(reply);
  return { fetch, ml: httpMlService({ baseUrl: 'http://ml.test:4100', fetch }) };
}

/** The address, method and body of the n-th request the fake fetch received. */
function sent(fetch: ReturnType<typeof serviceWith>['fetch'], n = 0) {
  const [input, init] = fetch.mock.calls[n] ?? [];
  if (!(input instanceof URL)) throw new Error('expected a URL');
  const body = init?.body;
  return {
    url: input.href,
    method: init?.method,
    body: typeof body === 'string' ? (JSON.parse(body) as unknown) : null,
  };
}

async function failure(promise: Promise<unknown>): Promise<MlError> {
  const error: unknown = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  if (!(error instanceof MlError)) throw new Error('expected an MlError');
  return error;
}

describe('the ML client', () => {
  it('sends the model, the study’s mode and the features, and returns the estimate', async () => {
    const { fetch, ml } = serviceWith(() => Promise.resolve(json(REPLY)));
    await expect(ml.estimate(REQUEST)).resolves.toEqual(REPLY);
    expect(sent(fetch)).toEqual({
      url: 'http://ml.test:4100/v1/estimate',
      method: 'POST',
      body: REQUEST,
    });
  });

  // Guard 5 (plan §3): the API never asks a lab model, which may read camera and mouse signals,
  // for a course study, whatever the service would say.
  it('refuses to ask a lab model for a course study, without calling the service', async () => {
    const { fetch, ml } = serviceWith(() => Promise.resolve(json(REPLY)));
    const error = await failure(ml.estimate({ ...REQUEST, model: 'lab-v1' }));
    expect(error.code).toBe('model_not_allowed');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('asks a lab model for a lab study', async () => {
    const reply = { ...REPLY, model: { ...REPLY.model, id: 'lab-v1' } };
    const { fetch, ml } = serviceWith(() => Promise.resolve(json(reply)));
    await ml.estimate({ ...REQUEST, model: 'lab-v1', mode: 'lab' });
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('reports a service that cannot be reached', async () => {
    const { ml } = serviceWith(() => Promise.reject(new TypeError('fetch failed')));
    expect((await failure(ml.estimate(REQUEST))).code).toBe('unavailable');
  });

  it('gives up after the time limit', async () => {
    // This fetch never answers; only the time limit's signal ends the call, as in a real fetch.
    const slow = httpMlService({
      baseUrl: 'http://ml.test:4100',
      timeoutMs: 20,
      fetch: (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(init.signal?.reason as Error);
          });
        }),
    });
    const error = await failure(slow.estimate(REQUEST));
    expect(error.code).toBe('timeout');
    expect(error.message).toContain('20 ms');
  });

  it('passes on the service’s own refusal', async () => {
    const { ml } = serviceWith(() =>
      Promise.resolve(
        json({ error: { code: 'invalid_features', message: 'Missing: runs5m.' } }, 400),
      ),
    );
    const error = await failure(ml.estimate(REQUEST));
    expect(error).toMatchObject({ code: 'invalid_features', message: 'Missing: runs5m.' });
  });

  it('refuses a reply that is not an estimate, or is for another model', async () => {
    const odd = serviceWith(() => Promise.resolve(json({ state: 'happy' })));
    expect((await failure(odd.ml.estimate(REQUEST))).code).toBe('invalid_reply');
    const other = serviceWith(() =>
      Promise.resolve(json({ ...REPLY, model: { ...REPLY.model, id: 'course-v2' } })),
    );
    expect((await failure(other.ml.estimate(REQUEST))).code).toBe('invalid_reply');
  });

  it('lists the models', async () => {
    const model = {
      id: 'course-v1',
      mode: 'course',
      kind: 'logistic_regression',
      version: '3808ddf258c5',
      sha256: 'ab'.repeat(32),
      synthetic: true,
      data: 'Synthetic sessions.',
      trainedAt: '2026-12-18T15:29:31Z',
      features: ['runs5m'],
      labels: ['not_struggling', 'struggling'],
      card: '# Model card: course-v1\n',
    };
    const { fetch, ml } = serviceWith(() => Promise.resolve(json({ models: [model] })));
    const [listed] = await ml.models();
    expect(listed).toMatchObject({ id: 'course-v1', synthetic: true, card: model.card });
    expect(sent(fetch)).toEqual({
      url: 'http://ml.test:4100/v1/models',
      method: 'GET',
      body: null,
    });
  });

  it('has a stand-in for servers without the service', async () => {
    expect((await failure(noMlService.estimate(REQUEST))).code).toBe('unavailable');
    expect((await failure(noMlService.models())).code).toBe('unavailable');
  });
});
