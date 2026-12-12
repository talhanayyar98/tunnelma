import { readFileSync } from 'node:fs';
import path from 'node:path';

import { testsOf } from '@tunnelma/shared';
import { loadPyodide } from 'pyodide';
import { beforeAll, describe, expect, it } from 'vitest';

import type { PythonRuntime } from './harness';
import { installHarness, runWithHarness } from './harness';
import {
  loadTasks,
  parseTaskYaml,
  taskSetToYaml,
  taskToYaml,
  TaskFileError,
  versionOf,
} from './index';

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

  it('gives every task scripted hints', () => {
    for (const task of tasks) expect(task.hints.length).toBeGreaterThanOrEqual(2);
  });

  it('versions change with the content and not with the solution', () => {
    const [task] = tasks;
    if (!task) throw new Error('No tasks');
    const { version: _version, solution: _solution, ...content } = task;
    expect(versionOf(content)).toBe(task.version);
    expect(versionOf({ ...content, prompt: `${content.prompt} ` })).not.toBe(task.version);
    expect(versionOf({ ...content, hints: [...content.hints, 'One more.'] })).not.toBe(
      task.version,
    );
  });

  it('hashes a task without example tests and hints as Phase 1 did', () => {
    const loops = tasks.find((t) => t.id === 'py-loops');
    if (!loops) throw new Error('No py-loops');
    // The version Phase 1 recorded for py-loops, before it had hints.
    expect(versionOf({ ...loops, hints: [], exampleTests: '' })).toBe('ed295e5d8dea');
  });
});

describe('YAML', () => {
  it('reads back what it writes, for a task and a task set', () => {
    for (const task of tasks) {
      const { version: _version, ...file } = task;
      const parsed = parseTaskYaml(taskToYaml(file));
      expect(parsed).toEqual({ kind: 'task', task: { format: 'tunnelma-task/1', ...file } });
    }
    const set = { title: 'Week 1', description: 'Basics', tasks: tasks.slice(0, 2) };
    const parsed = parseTaskYaml(taskSetToYaml(set));
    expect(parsed.kind).toBe('taskSet');
    if (parsed.kind === 'taskSet')
      expect(parsed.set.tasks.map((t) => t.id)).toEqual(set.tasks.map((t) => t.id));
  });

  it('writes the bundled files exactly as the exporter would', () => {
    for (const task of tasks) {
      const { version: _version, ...file } = task;
      const text = readFileSync(
        path.resolve(import.meta.dirname, `../tasks/${task.id}.task.yaml`),
        'utf8',
      );
      expect(text).toBe(taskToYaml(file));
    }
  });

  it('explains what is wrong with a file', () => {
    expect(() => parseTaskYaml('title: no format')).toThrow(TaskFileError);
    expect(() => parseTaskYaml('format: tunnelma-task/1\nid: Bad Id\n')).toThrow(/id/);
    expect(() => parseTaskYaml('a: [unclosed')).toThrow(/Not valid YAML/);
  });

  it('fills in optional fields', () => {
    const minimal = [
      'format: tunnelma-task/1',
      'id: tiny',
      'title: Tiny',
      'language: python',
      'difficulty: easy',
      'tags: []',
      'prompt: Do it.',
      'starterCode: ""',
      'tests: "def test_a():\\n    assert True\\n"',
    ].join('\n');
    const parsed = parseTaskYaml(minimal);
    expect(parsed).toMatchObject({
      kind: 'task',
      task: { hints: [], exampleTests: '', solution: '' },
    });
  });
});

describe.each(tasks)('task $id', (task) => {
  it('the solution passes every test', () => {
    const result = runWithHarness(python, task.solution, testsOf(task));
    expect(result.error).toBeNull();
    expect(result.tests.length).toBeGreaterThan(0);
    expect(result.tests.filter((t) => !t.passed)).toEqual([]);
  });

  it('the starter code does not pass every test', () => {
    const result = runWithHarness(python, task.starterCode, testsOf(task));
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
