import { afterEach, describe, expect, it, vi } from 'vitest';

import { PyodideRunner } from './pyodide-runner';
import type { RunRequest, WorkerMessage } from './types';

afterEach(() => {
  vi.useRealTimers();
});

/** A stand-in for the Pyodide worker: `respond` decides what each run answers. */
class FakeWorker extends EventTarget {
  static created: FakeWorker[] = [];
  terminated = false;
  readonly received: RunRequest[] = [];

  constructor(readonly respond: (request: RunRequest) => WorkerMessage | null) {
    super();
    FakeWorker.created.push(this);
    queueMicrotask(() => {
      this.emit({ type: 'ready' });
    });
  }

  postMessage(request: RunRequest): void {
    this.received.push(request);
    const answer = this.respond(request);
    if (answer)
      queueMicrotask(() => {
        this.emit(answer);
      });
  }

  terminate(): void {
    this.terminated = true;
  }

  emit(message: WorkerMessage): void {
    if (!this.terminated) this.dispatchEvent(new MessageEvent('message', { data: message }));
  }
}

function runner(respond: (request: RunRequest) => WorkerMessage | null, timeoutMs = 5_000) {
  FakeWorker.created = [];
  return new PyodideRunner({
    createWorker: () => new FakeWorker(respond) as unknown as Worker,
    timeoutMs,
  });
}

const passing = (request: RunRequest): WorkerMessage => ({
  type: 'result',
  id: request.id,
  durationMs: 3.14159,
  result: {
    status: 'ok',
    stdout: 'ok\n',
    stderr: '',
    error: null,
    tests: [{ name: 'test_a', passed: true }],
  },
});

describe('PyodideRunner', () => {
  it('sends the code and tests and returns the result', async () => {
    const r = runner(passing);
    await r.ready();
    const result = await r.run('print("ok")', 'def test_a(): pass');
    expect(result).toMatchObject({ status: 'ok', durationMs: 3.142, stdout: 'ok\n' });
    expect(FakeWorker.created[0]?.received[0]).toMatchObject({
      code: 'print("ok")',
      tests: 'def test_a(): pass',
    });
    r.dispose();
  });

  it('stops a run at the time limit and starts a fresh worker', async () => {
    vi.useFakeTimers();
    const r = runner((request) => (request.code === 'loop' ? null : passing(request)), 5_000);
    const run = r.run('loop', '');
    await vi.advanceTimersByTimeAsync(5_000);
    const result = await run;
    expect(result.status).toBe('timeout');
    expect(result.stderr).toContain('more than 5 seconds');
    expect(FakeWorker.created).toHaveLength(2);
    expect(FakeWorker.created[0]?.terminated).toBe(true);

    const next = r.run('print()', '');
    await vi.advanceTimersByTimeAsync(0);
    expect((await next).status).toBe('ok');
    r.dispose();
  });

  it('turns a failure inside the worker into an error result', async () => {
    const r = runner((request) => ({ type: 'error', id: request.id, message: 'boom' }));
    const result = await r.run('x', '');
    expect(result).toMatchObject({
      status: 'error',
      error: { type: 'RunnerError', message: 'boom' },
    });
    r.dispose();
  });

  it('runs one program at a time', async () => {
    const r = runner(passing);
    const [a, b] = await Promise.all([r.run('a', ''), r.run('b', '')]);
    expect([a.status, b.status]).toEqual(['ok', 'ok']);
    expect(FakeWorker.created[0]?.received.map((m) => m.code)).toEqual(['a', 'b']);
    r.dispose();
  });
});
