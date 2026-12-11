import { loadPyodide } from 'pyodide';
import { beforeAll, describe, expect, it } from 'vitest';

import type { PythonRuntime } from './harness';
import { installHarness, runWithHarness } from './harness';
import { loadTasks, toPublicTask, versionOf } from './index';

const tasks = loadTasks();
let python: PythonRuntime;

beforeAll(async () => {
  python = await loadPyodide();
  installHarness(python);
}, 120_000);

describe('task files', () => {
  it('has the 7 introductory tasks with unique ids', () => {
    expect(tasks.map((t) => t.id).sort()).toEqual([
      'py-conditionals',
      'py-debugging',
      'py-functions',
      'py-lists',
      'py-loops',
      'py-strings',
      'py-variables',
    ]);
  });

  it('keeps the solution out of the public task', () => {
    for (const task of tasks) expect(toPublicTask(task)).not.toHaveProperty('solution');
  });

  it('versions change with the content and nothing else', () => {
    const [task] = tasks;
    if (!task) throw new Error('No tasks');
    const { version: _version, solution: _solution, ...content } = task;
    expect(versionOf(content)).toBe(task.version);
    expect(versionOf({ ...content, prompt: `${content.prompt} ` })).not.toBe(task.version);
  });
});

describe.each(tasks)('task $id', (task) => {
  it('the solution passes every test', () => {
    const result = runWithHarness(python, task.solution, task.tests);
    expect(result.error).toBeNull();
    expect(result.tests.length).toBeGreaterThan(0);
    expect(result.tests.filter((t) => !t.passed)).toEqual([]);
  });

  it('the starter code does not pass every test', () => {
    const result = runWithHarness(python, task.starterCode, task.tests);
    const allPassed = result.status === 'ok' && result.tests.every((t) => t.passed);
    expect(allPassed).toBe(false);
  });
});

describe('harness', () => {
  const tests = 'def test_x():\n    assert x == 2, f"x is {x}"\n';

  it('captures printed output and reports each test', () => {
    const result = runWithHarness(python, 'x = 2\nprint("hi", x)\n', tests);
    expect(result).toMatchObject({ status: 'ok', stdout: 'hi 2\n', stderr: '', error: null });
    expect(result.tests).toEqual([{ name: 'test_x', passed: true }]);
  });

  it('gives the failing assertion message', () => {
    const result = runWithHarness(python, 'x = 3\n', tests);
    expect(result.tests).toEqual([{ name: 'test_x', passed: false, message: 'x is 3' }]);
  });

  it('reports a syntax error with its line and runs no tests', () => {
    const result = runWithHarness(python, 'x = 2\nif x\n', tests);
    expect(result.status).toBe('error');
    expect(result.error).toMatchObject({ type: 'SyntaxError', line: 2 });
    expect(result.tests).toEqual([]);
  });

  it('reports a runtime error at the line in the student code', () => {
    const result = runWithHarness(python, 'def f():\n    return y\n\nf()\n', tests);
    expect(result.error).toMatchObject({ type: 'NameError', line: 2 });
    expect(result.stderr).toContain("Line 2: NameError: name 'y' is not defined");
  });

  it('explains that input() is not available', () => {
    const result = runWithHarness(python, 'x = input()\n', tests);
    expect(result.error?.message).toContain('input() is not available');
  });

  it('does not show output printed while tests run', () => {
    const code = 'def f():\n    print("inside")\n    return 2\nx = 2\n';
    const result = runWithHarness(python, code, 'def test_f():\n    assert f() == 2\n');
    expect(result.stdout).toBe('');
    expect(result.tests[0]?.passed).toBe(true);
  });

  it('starts every run with a clean namespace', () => {
    runWithHarness(python, 'leftover = 1\n', tests);
    const result = runWithHarness(python, 'x = 2\nprint(leftover)\n', tests);
    expect(result.error?.type).toBe('NameError');
  });
});
