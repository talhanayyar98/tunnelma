import { newId } from '@tunnelma/shared';
import { describe, expect, it } from 'vitest';

import { FAKE_HINT_EN, FakeProvider } from './fake';
import type { LlmProvider, LlmReply, LlmRequest } from './provider';
import { LlmError } from './provider';
import type { WriteInput } from './write';
import { writeHint } from './write';

const input = (code = 'def sum_to(n):\n    return 0\n', timeoutSec = 2): WriteInput => ({
  settings: { model: 'm', promptVersion: 'hint-v1', temperature: 0.2, language: 'en', timeoutSec },
  audience: 'solo',
  context: {
    task: { title: 'Adding up numbers', prompt: 'Write sum_to.' },
    code,
    latest: { kind: 'tests', failed: [{ name: 'test_ten' }] },
    rule: 'failed_runs',
    earlierHints: [],
  },
  check: { solution: 'def sum_to(n):\n    return sum(range(1, n + 1))\n', code },
});

/** A provider that answers from a script, one entry per request. */
function scripted(steps: (LlmReply | LlmError)[]): LlmProvider & { requests: LlmRequest[] } {
  const requests: LlmRequest[] = [];
  return {
    id: 'fake',
    defaultModel: 'm',
    requests,
    generate(request) {
      requests.push(request);
      const step = steps[requests.length - 1];
      if (!step) return Promise.reject(new Error('no more steps'));
      return step instanceof LlmError ? Promise.reject(step) : Promise.resolve(step);
    },
  };
}

const deps = (provider: LlmProvider) => ({
  provider,
  now: () => new Date(),
  newId: () => newId(),
  sleep: () => Promise.resolve(),
});

describe('writeHint', () => {
  it('returns a hint that passes the check, with one call record', async () => {
    const result = await writeHint(deps(new FakeProvider()), input());
    expect(result).toMatchObject({ text: FAKE_HINT_EN });
    expect(result.calls).toMatchObject([{ attempt: 1, check: 'passed', reply: FAKE_HINT_EN }]);
    expect(result.calls[0]?.inputTokens).toBeGreaterThan(0);
  });

  it('asks again once after a rejected reply, saying why, then falls back', async () => {
    const result = await writeHint(deps(new FakeProvider()), input('# fake:solution\n'));
    expect(result).toMatchObject({ fallback: 'rejected' });
    expect(result.calls.map((c) => [c.attempt, c.check])).toEqual([
      [1, 'code_block'],
      [2, 'code_block'],
    ]);
    expect(result.calls[1]?.prompt).toContain('it contained a code block');
  });

  it('uses a good second reply', async () => {
    const provider = scripted([{ text: 'x = 1\ny = 2' }, { text: 'What should it return?' }]);
    const result = await writeHint(deps(provider), input());
    expect(result).toMatchObject({ text: 'What should it return?' });
    expect(provider.requests).toHaveLength(2);
  });

  it('retries a quick transient failure, but not a permanent one', async () => {
    const transient = scripted([new LlmError('busy', true, 503), { text: 'Which test fails?' }]);
    expect(await writeHint(deps(transient), input())).toMatchObject({ text: 'Which test fails?' });
    const permanent = scripted([new LlmError('bad model', false, 400)]);
    const result = await writeHint(deps(permanent), input());
    expect(result).toMatchObject({ fallback: 'error', calls: [{ error: 'bad model' }] });
    expect(permanent.requests).toHaveLength(1);
  });

  it('falls back when the time is up', async () => {
    const started = Date.now();
    const result = await writeHint(deps(new FakeProvider()), input('# fake:slow\n', 2));
    expect(result).toMatchObject({ fallback: 'timeout', calls: [{ error: 'no reply in time' }] });
    expect(Date.now() - started).toBeLessThan(3_000);
  });
});
