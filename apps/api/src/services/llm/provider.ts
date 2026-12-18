/**
 * Language model providers, behind one interface (BUILD_SPEC §4). The API is the only caller; the
 * browser never sees a provider, a key or a prompt.
 */
import type { LlmProviderId } from '@tunnelma/shared';

export interface LlmRequest {
  model: string;
  system: string;
  prompt: string;
  temperature: number;
  maxOutputTokens: number;
  /** Aborts the request when the hint's time is up. */
  signal: AbortSignal;
}

export interface LlmReply {
  text: string;
  /** The model version the provider says it used. */
  modelVersion?: string | undefined;
  inputTokens?: number | undefined;
  outputTokens?: number | undefined;
}

export interface LlmProvider {
  readonly id: LlmProviderId;
  /** Model offered when a study is set up. */
  readonly defaultModel: string;
  generate(request: LlmRequest): Promise<LlmReply>;
}

/** The providers configured on this server, by id. */
export type LlmProviders = Partial<Record<LlmProviderId, LlmProvider>>;

/** A failed request. `transient` errors (rate limits, overload, network) are worth one retry. */
export class LlmError extends Error {
  constructor(
    message: string,
    readonly transient: boolean,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'LlmError';
  }
}

/** Statuses worth one more try: rate limited, overloaded or a passing server error. */
const TRANSIENT_STATUS = new Set([408, 429, 500, 502, 503, 504]);

/** Turns a non-OK HTTP answer into an LlmError, with the provider's message cut short. */
export async function httpError(provider: string, res: Response): Promise<LlmError> {
  let detail = '';
  try {
    detail = (await res.text()).replace(/\s+/g, ' ').slice(0, 200);
  } catch {
    // The body is only for the message.
  }
  return new LlmError(
    `${provider} answered HTTP ${String(res.status)}${detail ? `: ${detail}` : ''}`,
    TRANSIENT_STATUS.has(res.status),
    res.status,
  );
}

/** A fetch that failed before an answer came: aborted (time is up) or a network problem. */
export function fetchError(provider: string, error: unknown): LlmError {
  const name = (error as { name?: unknown } | null)?.name;
  if (name === 'AbortError' || name === 'TimeoutError') {
    return new LlmError('no reply in time', false);
  }
  const message = error instanceof Error ? error.message : String(error);
  return new LlmError(`${provider} could not be reached: ${message.slice(0, 200)}`, true);
}

/** POSTs JSON and returns the parsed answer, or throws an LlmError. */
export async function postJson(
  provider: string,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  signal: AbortSignal,
): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    throw fetchError(provider, error);
  }
  if (!res.ok) throw await httpError(provider, res);
  try {
    return await res.json();
  } catch (error) {
    throw fetchError(provider, error);
  }
}

/** Reads a path such as ['candidates', 0, 'content'] from an unknown JSON value. */
export function at(value: unknown, ...path: (string | number)[]): unknown {
  let current = value;
  for (const key of path) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<string | number, unknown>)[key];
  }
  return current;
}

export const asNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

export const asString = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;
