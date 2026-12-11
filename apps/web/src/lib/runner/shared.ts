import { PyodideRunner } from './pyodide-runner';

let runner: PyodideRunner | null = null;

/** One Python runner per tab, started on first use: loading Pyodide takes a few seconds. */
export function sharedRunner(): PyodideRunner {
  runner ??= new PyodideRunner();
  return runner;
}

export function disposeSharedRunner(): void {
  runner?.dispose();
  runner = null;
}
