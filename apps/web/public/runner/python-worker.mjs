// @ts-check
/**
 * Runs Python for the task view, so a slow or endless program never freezes the page.
 *
 * A plain ES module worker, served as is: bundlers start workers as classic workers, which
 * Pyodide does not support. Pyodide is loaded from this server (/pyodide/), never from a CDN.
 * The page first sends the harness (from @tunnelma/tasks/harness), then one run at a time, and
 * checks every result itself.
 */
import { loadPyodide } from '/pyodide/pyodide.mjs';

/** @type {Promise<(code: string, tests: string) => string>} */
const booting = new Promise((resolve) => {
  /** @param {MessageEvent} event */
  const onInit = (event) => {
    if (event.data?.type !== 'init') return;
    self.removeEventListener('message', onInit);
    resolve(event.data.harness);
  };
  self.addEventListener('message', onInit);
}).then(async (harness) => {
  const python = await loadPyodide({ indexURL: '/pyodide/' });
  python.runPython(String(harness));
  return python.runPython('_tunnelma_run');
});

booting.then(
  () => {
    self.postMessage({ type: 'ready' });
  },
  (error) => {
    self.postMessage({ type: 'failed', message: String(error) });
  },
);

self.addEventListener('message', (event) => {
  if (event.data?.type !== 'run') return;
  const { id, code, tests } = event.data;
  booting.then(
    (run) => {
      const started = performance.now();
      try {
        const json = run(code, tests);
        self.postMessage({ type: 'result', id, durationMs: performance.now() - started, json });
      } catch (error) {
        self.postMessage({ type: 'error', id, message: String(error) });
      }
    },
    () => undefined,
  );
});
