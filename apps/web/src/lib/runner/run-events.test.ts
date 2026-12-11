import { ClientEvent, RUN_OUTPUT_LIMIT } from '@tunnelma/shared';
import { sampleEvent } from '@tunnelma/shared/testing';
import { describe, expect, it } from 'vitest';

import { isSolved, runPayloads } from './run-events';
import type { RunResult } from './types';

const RUN_ID = '01a264e3-365f-76ec-99ce-373b016bbf75';

function result(overrides: Partial<RunResult>): RunResult {
  return {
    status: 'ok',
    durationMs: 12.5,
    stdout: '',
    stderr: '',
    error: null,
    tests: [],
    ...overrides,
  };
}

/** Each payload must make a valid event. */
function expectValid(type: 'code.run' | 'code.error' | 'test.result', payload: unknown) {
  const parsed = ClientEvent.safeParse({ ...sampleEvent(type), payload });
  expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
}

describe('runPayloads', () => {
  it('reports passing tests and no error', () => {
    const r = result({
      stdout: 'hi\n',
      tests: [
        { name: 'test_a', passed: true },
        { name: 'test_b', passed: false, message: 'expected 6' },
      ],
    });
    const p = runPayloads('py-loops', RUN_ID, 7, r);
    expect(p.run).toMatchObject({
      status: 'ok',
      docVersion: 7,
      stdout: 'hi\n',
      stdoutTruncated: false,
    });
    expect(p.error).toBeNull();
    expect(p.tests).toMatchObject({ passed: 1, total: 2 });
    expect(p.tests?.tests[1]).toEqual({ name: 'test_b', passed: false, message: 'expected 6' });
    expectValid('code.run', p.run);
    expectValid('test.result', p.tests);
    expect(isSolved(r)).toBe(false);
  });

  it('reports an error with its line, and no test result', () => {
    const r = result({
      status: 'error',
      stderr: 'Line 3: NameError: name x is not defined\n',
      error: { type: 'NameError', message: "name 'x' is not defined", line: 3 },
    });
    const p = runPayloads('py-loops', RUN_ID, 2, r);
    expect(p.error).toEqual({
      taskId: 'py-loops',
      runId: RUN_ID,
      errorType: 'NameError',
      message: "name 'x' is not defined",
      line: 3,
    });
    expect(p.tests).toBeNull();
    expectValid('code.error', p.error);
  });

  it('leaves out an unknown line', () => {
    const r = result({ status: 'error', error: { type: 'MemoryError', message: '', line: null } });
    expect(runPayloads('py-loops', RUN_ID, 0, r).error).not.toHaveProperty('line');
  });

  it('cuts long output and says so', () => {
    const r = result({ stdout: 'x'.repeat(RUN_OUTPUT_LIMIT + 10) });
    const { run } = runPayloads('py-loops', RUN_ID, 0, r);
    expect(run.stdout).toHaveLength(RUN_OUTPUT_LIMIT);
    expect(run.stdoutTruncated).toBe(true);
    expectValid('code.run', run);
  });

  it('reports a timeout without tests', () => {
    const p = runPayloads('py-loops', RUN_ID, 0, result({ status: 'timeout', stderr: 'Stopped' }));
    expect(p.run.status).toBe('timeout');
    expect(p.tests).toBeNull();
    expect(p.error).toBeNull();
  });
});

describe('isSolved', () => {
  it('needs at least one test, all passing', () => {
    expect(isSolved(result({ tests: [{ name: 'test_a', passed: true }] }))).toBe(true);
    expect(isSolved(result({ tests: [] }))).toBe(false);
    expect(isSolved(result({ status: 'error', tests: [{ name: 't', passed: true }] }))).toBe(false);
  });
});
