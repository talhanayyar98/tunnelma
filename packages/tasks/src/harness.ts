/**
 * The Python harness that runs a student's code and then the hidden tests. The browser runner
 * and the task check in CI both use it, so a task behaves the same in both places.
 * No Node or browser APIs here: this file is bundled into the web app.
 */
import { z } from 'zod';

export const HARNESS_SOURCE = String.raw`
import builtins as _builtins
import io as _io
import json as _json
import sys as _sys
import traceback as _traceback


def _tunnelma_no_input(*_args, **_kwargs):
    raise RuntimeError("input() is not available here. Use the values given in the task.")


def _tunnelma_line(error):
    if isinstance(error, SyntaxError) and error.filename == "main.py":
        return error.lineno
    line = None
    for frame in _traceback.extract_tb(error.__traceback__):
        if frame.filename == "main.py":
            line = frame.lineno
    return line


def _tunnelma_run(code, tests):
    result = {"status": "ok", "stdout": "", "stderr": "", "error": None, "tests": []}
    out, err = _io.StringIO(), _io.StringIO()
    namespace = {"__name__": "__main__", "input": _tunnelma_no_input}
    saved = _sys.stdout, _sys.stderr
    _sys.stdout, _sys.stderr = out, err
    try:
        try:
            exec(compile(code, "main.py", "exec"), namespace)
        except Exception as error:
            line = _tunnelma_line(error)
            message = str(error.msg) if isinstance(error, SyntaxError) else str(error)
            result["status"] = "error"
            result["error"] = {"type": type(error).__name__, "message": message, "line": line}
            where = f"Line {line}: " if line else ""
            print(f"{where}{type(error).__name__}: {message}", file=err)

        if result["status"] == "ok":
            # Output printed while the tests call the student's functions is not shown.
            _sys.stdout, _sys.stderr = _io.StringIO(), _io.StringIO()
            test_namespace = dict(namespace)
            exec(compile(tests, "tests.py", "exec"), test_namespace)
            for name, test in list(test_namespace.items()):
                if not (name.startswith("test_") and callable(test)):
                    continue
                if getattr(getattr(test, "__code__", None), "co_filename", "") != "tests.py":
                    continue
                try:
                    test()
                    result["tests"].append({"name": name, "passed": True})
                except AssertionError as error:
                    message = str(error) or "The check did not pass."
                    result["tests"].append({"name": name, "passed": False, "message": message})
                except Exception as error:
                    message = f"{type(error).__name__}: {error}"
                    result["tests"].append({"name": name, "passed": False, "message": message})
    finally:
        _sys.stdout, _sys.stderr = saved
    result["stdout"] = out.getvalue()
    result["stderr"] = err.getvalue()
    return _json.dumps(result)
`;

/** What `_tunnelma_run` returns, parsed. */
export const HarnessResult = z.object({
  status: z.enum(['ok', 'error']),
  stdout: z.string(),
  stderr: z.string(),
  error: z
    .object({ type: z.string(), message: z.string(), line: z.number().int().nullable() })
    .nullable(),
  tests: z.array(
    z.object({ name: z.string(), passed: z.boolean(), message: z.string().optional() }),
  ),
});
export type HarnessResult = z.infer<typeof HarnessResult>;

/** The minimum of Pyodide's API the harness needs, so callers can pass any Pyodide instance. */
export interface PythonRuntime {
  runPython: (code: string) => unknown;
}

/** Loads the harness into a fresh runtime. Call once per runtime. */
export function installHarness(python: PythonRuntime): void {
  python.runPython(HARNESS_SOURCE);
}

/** Runs code and then tests in a runtime that has the harness installed. */
export function runWithHarness(python: PythonRuntime, code: string, tests: string): HarnessResult {
  const run = python.runPython('_tunnelma_run');
  if (typeof run !== 'function') throw new Error('The harness is not installed.');
  const json = (run as (code: string, tests: string) => unknown)(code, tests);
  if (typeof json !== 'string') throw new Error('The harness returned no result.');
  return HarnessResult.parse(JSON.parse(json));
}
