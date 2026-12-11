import type { HarnessResult } from '@tunnelma/tasks/harness';

/** The outcome of running the student's code and then the hidden tests. */
export interface RunResult {
  /** ok: the code ran (the tests may still fail). error: it raised an error. timeout: it was stopped. */
  status: 'ok' | 'error' | 'timeout';
  durationMs: number;
  stdout: string;
  stderr: string;
  error: HarnessResult['error'];
  tests: HarnessResult['tests'];
}

/** Runs code for a task. One implementation in Phase 1: Python through Pyodide in a Web Worker. */
export interface CodeRunner {
  /** Resolves when the runtime has loaded; rejects if it cannot load. */
  ready(): Promise<void>;
  run(code: string, tests: string): Promise<RunResult>;
  dispose(): void;
}

/** Messages to the runner's worker (public/runner/python-worker.mjs). */
export type ToWorker =
  { type: 'init'; harness: string } | { type: 'run'; id: number; code: string; tests: string };

/** Messages from the worker. `json` is the harness's answer, checked by the page. */
export type WorkerMessage =
  | { type: 'ready' }
  | { type: 'failed'; message: string }
  | { type: 'result'; id: number; durationMs: number; json: string }
  | { type: 'error'; id: number; message: string };
