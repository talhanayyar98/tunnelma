import { once } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { GeminiProvider } from './gemini';
import { OpenAiCompatibleProvider } from './openai-compatible';
import type { LlmRequest } from './provider';
import { LlmError } from './provider';

interface Seen {
  url: string;
  headers: IncomingMessage['headers'];
  body: Record<string, unknown>;
}

/** A stand-in server: each test sets how it answers. */
let answer: (req: IncomingMessage, res: ServerResponse) => void = (_req, res) => res.end();
const seen: Seen[] = [];
let base = '';
const server = createServer((req, res) => {
  let raw = '';
  req.on('data', (chunk: Buffer) => (raw += chunk.toString()));
  req.on('end', () => {
    seen.push({
      url: req.url ?? '',
      headers: req.headers,
      body: JSON.parse(raw || '{}') as Record<string, unknown>,
    });
    answer(req, res);
  });
});
beforeAll(async () => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});

const json = (status: number, body: unknown) => (_req: IncomingMessage, res: ServerResponse) => {
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
};

const request = (timeoutMs = 2_000): LlmRequest => ({
  model: 'model-1',
  system: 'Be brief.',
  prompt: 'Help.',
  temperature: 0.2,
  maxOutputTokens: 1_024,
  signal: AbortSignal.timeout(timeoutMs),
});

async function failure(promise: Promise<unknown>): Promise<LlmError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof LlmError) return error;
    throw error;
  }
  throw new Error('expected a failure');
}

describe('GeminiProvider', () => {
  const gemini = () =>
    new GeminiProvider({
      apiKey: 'secret-key',
      defaultModel: 'model-1',
      baseUrl: base,
      thinkingLevel: 'low',
    });

  it('sends the key in a header, the system prompt apart, and reads the text and tokens', async () => {
    seen.length = 0;
    answer = json(200, {
      candidates: [
        {
          content: {
            parts: [
              { text: 'Thinking…', thought: true },
              { text: 'What does ' },
              { text: 'it return?' },
            ],
          },
        },
      ],
      usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 7 },
      modelVersion: 'model-1-001',
    });
    const reply = await gemini().generate(request());
    expect(reply).toEqual({
      text: 'What does it return?',
      modelVersion: 'model-1-001',
      inputTokens: 50,
      outputTokens: 7,
    });
    expect(seen[0]?.url).toBe('/v1beta/models/model-1:generateContent');
    expect(seen[0]?.url).not.toContain('secret-key');
    expect(seen[0]?.headers['x-goog-api-key']).toBe('secret-key');
    expect(seen[0]?.body).toMatchObject({
      systemInstruction: { parts: [{ text: 'Be brief.' }] },
      contents: [{ role: 'user', parts: [{ text: 'Help.' }] }],
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: 1_024,
        thinkingConfig: { thinkingLevel: 'low' },
      },
    });
  });

  it('marks rate limits as transient and bad requests as not', async () => {
    answer = json(429, { error: { message: 'Resource exhausted' } });
    const limited = await failure(gemini().generate(request()));
    expect([limited.transient, limited.status]).toEqual([true, 429]);
    expect(limited.message).toContain('Resource exhausted');
    answer = json(400, { error: { message: 'Unknown model' } });
    expect((await failure(gemini().generate(request()))).transient).toBe(false);
  });

  it('fails without text, and when the time is up', async () => {
    answer = json(200, { candidates: [{ finishReason: 'SAFETY' }] });
    expect((await failure(gemini().generate(request()))).message).toContain('SAFETY');
    answer = () => undefined; // never answers
    const slow = await failure(gemini().generate(request(100)));
    expect(slow.message).toBe('no reply in time');
  });
});

describe('OpenAiCompatibleProvider', () => {
  it('sends a chat request with the key as a bearer token and reads the reply', async () => {
    seen.length = 0;
    answer = json(200, {
      model: 'llama-x',
      choices: [{ message: { content: 'Which line fails?' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 40, completion_tokens: 4 },
    });
    const provider = new OpenAiCompatibleProvider({
      baseUrl: `${base}/v1/`,
      apiKey: 'k',
      defaultModel: 'llama-x',
    });
    const reply = await provider.generate(request());
    expect(reply).toEqual({
      text: 'Which line fails?',
      modelVersion: 'llama-x',
      inputTokens: 40,
      outputTokens: 4,
    });
    expect(seen[0]?.url).toBe('/v1/chat/completions');
    expect(seen[0]?.headers.authorization).toBe('Bearer k');
    expect(seen[0]?.body).toMatchObject({
      model: 'model-1',
      messages: [
        { role: 'system', content: 'Be brief.' },
        { role: 'user', content: 'Help.' },
      ],
      temperature: 0.2,
      max_tokens: 1_024,
    });
  });

  it('works without a key, and reports a server that cannot be reached', async () => {
    seen.length = 0;
    answer = json(503, {});
    const provider = new OpenAiCompatibleProvider({ baseUrl: `${base}/v1`, defaultModel: 'm' });
    expect((await failure(provider.generate(request()))).transient).toBe(true);
    expect(seen[0]?.headers.authorization).toBeUndefined();
    const gone = new OpenAiCompatibleProvider({
      baseUrl: 'http://127.0.0.1:9/v1',
      defaultModel: 'm',
    });
    const error = await failure(gone.generate(request()));
    expect([error.transient, error.message]).toEqual([
      true,
      expect.stringContaining('could not be reached'),
    ]);
  });
});
