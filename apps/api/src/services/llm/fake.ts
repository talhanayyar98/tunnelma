/**
 * Canned replies, for tests and the end-to-end run; enabled only with LLM_FAKE=true. A marker in
 * the student's code chooses the behaviour, so a test can steer it through the editor:
 *
 * - `fake:solution`: replies with code (fails the output check every time);
 * - `fake:slow`: never replies (the hint's time runs out);
 * - `fake:error`: the provider fails with HTTP 500;
 * - otherwise a short guiding question.
 */
import type { LlmProvider, LlmReply, LlmRequest } from './provider';
import { LlmError } from './provider';

export const FAKE_MODEL = 'fake-hints-1';

export const FAKE_HINT_EN =
  'Look at the line the error points to. What value does each name have when that line runs?';
export const FAKE_HINT_FI =
  'Katso riviä, johon virhe viittaa. Mikä arvo kullakin nimellä on, kun rivi suoritetaan?';

const tokensOf = (text: string): number => Math.ceil(text.length / 4);

export class FakeProvider implements LlmProvider {
  readonly id = 'fake' as const;
  readonly defaultModel = FAKE_MODEL;

  async generate(request: LlmRequest): Promise<LlmReply> {
    const { prompt, signal } = request;
    if (prompt.includes('fake:slow')) {
      await new Promise<never>((_resolve, reject) => {
        const fail = () => {
          reject(new DOMException('aborted', 'AbortError'));
        };
        if (signal.aborted) fail();
        signal.addEventListener('abort', fail, { once: true });
      }).catch(() => {
        throw new LlmError('no reply in time', false);
      });
    }
    if (prompt.includes('fake:error')) throw new LlmError('fake answered HTTP 500', false, 500);
    const text = prompt.includes('fake:solution')
      ? 'Here is the fixed code:\n```python\ndef sum_to(n):\n    return sum(range(1, n + 1))\n```'
      : prompt.includes('in Finnish')
        ? FAKE_HINT_FI
        : FAKE_HINT_EN;
    return Promise.resolve({
      text,
      modelVersion: FAKE_MODEL,
      inputTokens: tokensOf(request.system) + tokensOf(prompt),
      outputTokens: tokensOf(text),
    });
  }
}
