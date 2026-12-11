/**
 * Runs Python in a Web Worker, so a slow or endless program never freezes the page. Pyodide is
 * loaded from this server (public/pyodide), never from a CDN.
 */
import type { PyodideAPI } from 'pyodide';
import { installHarness, runWithHarness } from '@tunnelma/tasks/harness';

import type { RunRequest, WorkerMessage } from './types';

interface WorkerScope {
  location: Location;
  postMessage(message: WorkerMessage): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<RunRequest>) => void): void;
}

const scope = self as unknown as WorkerScope;
const indexURL = new URL('/pyodide/', scope.location.origin).href;

async function boot(): Promise<PyodideAPI> {
  const url = `${indexURL}pyodide.mjs`;
  const pyodide = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url)) as {
    loadPyodide: (options: { indexURL: string }) => Promise<PyodideAPI>;
  };
  const python = await pyodide.loadPyodide({ indexURL });
  installHarness(python);
  return python;
}

const booting = boot();
booting.then(
  () => {
    scope.postMessage({ type: 'ready' });
  },
  (error: unknown) => {
    scope.postMessage({ type: 'failed', message: String(error) });
  },
);

scope.addEventListener('message', (event) => {
  const { id, code, tests } = event.data;
  void booting.then((python) => {
    const started = performance.now();
    try {
      const result = runWithHarness(python, code, tests);
      scope.postMessage({ type: 'result', id, durationMs: performance.now() - started, result });
    } catch (error) {
      scope.postMessage({ type: 'error', id, message: String(error) });
    }
  });
});
