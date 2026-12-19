/**
 * Requests to Tunnelma as a browser makes them: to the same-origin `/api` of the web server,
 * which forwards them to the API. Every request is timed under its route (with ids replaced by
 * `:id`), and failures are counted by status code or network error.
 */
import type { Metrics } from './metrics';

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super(`HTTP ${String(status)}: ${body.slice(0, 300)}`);
  }
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH';
  body?: unknown;
  token?: string;
  cookie?: string;
  /** Give up after this many ms (default 15 s, as the browser's uploader does). */
  timeoutMs?: number;
}

/** The route of a path, for grouping: `/api/sessions/0193…/support` → `/api/sessions/:id/support`. */
export function routeOf(method: string, path: string): string {
  const bare = path.split('?')[0] ?? path;
  const route = bare
    .split('/')
    .map((part) => (/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(part) || /^\d+$/.test(part) ? ':id' : part))
    .join('/')
    .replace(/^\/api\/join\/[^/]+$/, '/api/join/:code');
  return `${method} ${route}`;
}

export class Client {
  constructor(
    readonly baseUrl: string,
    private readonly metrics: Metrics,
  ) {}

  /** Sends a request and returns the parsed JSON answer; throws HttpError on a status ≥ 400. */
  async json<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const { bytes } = await this.request(path, options);
    const text = new TextDecoder().decode(bytes);
    return (text ? JSON.parse(text) : null) as T;
  }

  /** Sends a request and reads the whole answer, as a browser waits for it. */
  async request(
    path: string,
    options: RequestOptions = {},
  ): Promise<{ headers: Headers; bytes: Uint8Array }> {
    const method = options.method ?? (options.body === undefined ? 'GET' : 'POST');
    const route = routeOf(method, path);
    const headers: Record<string, string> = {};
    if (options.body !== undefined) headers['content-type'] = 'application/json';
    if (options.token) headers.authorization = `Bearer ${options.token}`;
    if (options.cookie) headers.cookie = options.cookie;
    const started = performance.now();
    let response: Response;
    let bytes: Uint8Array;
    try {
      response = await fetch(new URL(path, this.baseUrl), {
        method,
        headers,
        ...(options.body !== undefined && { body: JSON.stringify(options.body) }),
        signal: AbortSignal.timeout(options.timeoutMs ?? 15_000),
      });
      bytes = new Uint8Array(await response.arrayBuffer());
    } catch (error) {
      this.metrics.error(route, networkError(error));
      throw error;
    }
    if (!response.ok) {
      this.metrics.error(route, String(response.status));
      throw new HttpError(response.status, new TextDecoder().decode(bytes));
    }
    this.metrics.time(route, performance.now() - started);
    return { headers: response.headers, bytes };
  }
}

function networkError(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === 'TimeoutError') return 'timeout';
    const cause = (error as { cause?: { code?: unknown } }).cause;
    if (typeof cause?.code === 'string') return cause.code;
    return error.name;
  }
  return 'error';
}
