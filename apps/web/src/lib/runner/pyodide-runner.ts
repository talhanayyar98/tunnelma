import { RUN_TIME_LIMIT_MS } from '@tunnelma/shared';
import { HARNESS_SOURCE, HarnessResult } from '@tunnelma/tasks/harness';

import type { CodeRunner, RunResult, ToWorker, WorkerMessage } from './types';

interface Pending {
  id: number;
  settle: (message: WorkerMessage) => void;
}

/** The worker is served unbundled from public/: Pyodide needs a module worker. */
function createWorker(): Worker {
  return new Worker('/runner/python-worker.mjs', { type: 'module', name: 'python' });
}

/**
 * Python through Pyodide in a Web Worker. A run that takes longer than the time limit is stopped
 * by ending the worker; a fresh one is started for the next run (which takes a few seconds).
 */
export class PyodideRunner implements CodeRunner {
  readonly #create: () => Worker;
  readonly #timeoutMs: number;
  #worker!: Worker;
  #ready!: Promise<void>;
  #pending: Pending | null = null;
  #queue: Promise<unknown> = Promise.resolve();
  #nextId = 1;
  #disposed = false;

  constructor(options: { createWorker?: () => Worker; timeoutMs?: number } = {}) {
    this.#create = options.createWorker ?? createWorker;
    this.#timeoutMs = options.timeoutMs ?? RUN_TIME_LIMIT_MS;
    this.#boot();
  }

  ready(): Promise<void> {
    return this.#ready;
  }

  /** Runs one program at a time; a second call waits for the first. */
  run(code: string, tests: string): Promise<RunResult> {
    const run = this.#queue.then(() => this.#run(code, tests));
    this.#queue = run.catch(() => undefined);
    return run;
  }

  dispose(): void {
    this.#disposed = true;
    this.#worker.terminate();
  }

  #boot(): void {
    const worker = this.#create();
    this.#worker = worker;
    this.#post({ type: 'init', harness: HARNESS_SOURCE });
    this.#ready = new Promise((resolve, reject) => {
      worker.addEventListener('message', (event: MessageEvent<WorkerMessage>) => {
        const message = event.data;
        if (message.type === 'ready') resolve();
        else if (message.type === 'failed')
          reject(new Error(`Python could not start: ${message.message}`));
        else if (this.#pending?.id === message.id) this.#pending.settle(message);
      });
      worker.addEventListener('error', (event) => {
        event.preventDefault();
        reject(new Error('Python could not start.'));
        this.#pending?.settle({
          type: 'error',
          id: this.#pending.id,
          message: 'The runner stopped unexpectedly.',
        });
      });
    });
    // Callers see the failure through ready() and run(); this only avoids an unhandled rejection.
    this.#ready.catch(() => undefined);
  }

  async #run(code: string, tests: string): Promise<RunResult> {
    if (this.#disposed) throw new Error('The runner was closed.');
    await this.#ready;
    const id = this.#nextId++;
    return new Promise<RunResult>((resolve) => {
      const timer = setTimeout(() => {
        this.#pending = null;
        this.#worker.terminate();
        if (!this.#disposed) this.#boot();
        resolve({
          status: 'timeout',
          durationMs: this.#timeoutMs,
          stdout: '',
          stderr: `Stopped: the program ran for more than ${String(this.#timeoutMs / 1000)} seconds. Check for a loop that never ends.`,
          error: null,
          tests: [],
        });
      }, this.#timeoutMs);
      this.#pending = {
        id,
        settle: (message) => {
          clearTimeout(timer);
          this.#pending = null;
          const result = message.type === 'result' ? parseResult(message.json) : null;
          if (message.type === 'result' && result) {
            const durationMs = Math.round(message.durationMs * 1000) / 1000;
            resolve({ ...result, durationMs });
          } else {
            const text =
              message.type === 'error' || message.type === 'failed' ? message.message : '';
            resolve({
              status: 'error',
              durationMs: 0,
              stdout: '',
              stderr: `The runner failed: ${text}`,
              error: { type: 'RunnerError', message: text, line: null },
              tests: [],
            });
          }
        },
      };
      this.#post({ type: 'run', id, code, tests });
    });
  }

  #post(message: ToWorker): void {
    this.#worker.postMessage(message);
  }
}

function parseResult(json: string): HarnessResult | null {
  try {
    const parsed = HarnessResult.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
