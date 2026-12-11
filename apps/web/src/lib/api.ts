/** Calls to the API through this server's same-origin /api proxy (ADR 0002). */
import { ApiError } from '@tunnelma/shared';
import { z } from 'zod';

/** An error answer from the API, or no answer at all (`status` 0). */
export class ApiRequestError extends Error {
  override readonly name = 'ApiRequestError';
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface ApiOptions<S extends z.ZodType> {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** A participant's token, sent as a Bearer token. Researchers use the login cookie instead. */
  token?: string;
  /** Checks the answer; without it the answer is returned as unknown. */
  schema?: S;
  signal?: AbortSignal;
}

/** Sends a request to `/api{path}` and returns the checked answer, or throws ApiRequestError. */
export async function api<S extends z.ZodType>(
  path: string,
  options: ApiOptions<S> = {},
): Promise<z.output<S>> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: options.method ?? 'GET',
      headers,
      cache: 'no-store',
      ...(options.body !== undefined && { body: JSON.stringify(options.body) }),
      ...(options.signal && { signal: options.signal }),
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new ApiRequestError(
      0,
      'network',
      'The server could not be reached. Check your connection.',
    );
  }
  const body: unknown = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    const parsed = ApiError.safeParse(body);
    if (parsed.success) {
      const { code, message, details } = parsed.data.error;
      throw new ApiRequestError(res.status, code, message, details);
    }
    throw new ApiRequestError(
      res.status,
      'http_error',
      `The server answered with an error (${String(res.status)}).`,
    );
  }
  if (!options.schema) return body as z.output<S>;
  const checked = options.schema.safeParse(body);
  if (!checked.success) {
    throw new ApiRequestError(
      res.status,
      'bad_response',
      'The server sent an answer this page does not understand.',
    );
  }
  return checked.data;
}

/** A message for people, from any error. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Something went wrong.';
}

/** The details of a rejected request body: what is wrong in which field. */
const Issues = z.object({
  issues: z.array(z.object({ path: z.string(), message: z.string() })),
});

/** A message for people, from any error; for a rejected form, with what is wrong in each field. */
export function problemText(error: unknown): string {
  if (error instanceof ApiRequestError) {
    const details = Issues.safeParse(error.details);
    if (details.success && details.data.issues.length > 0) {
      const issues = details.data.issues.map((i) =>
        i.path ? `${i.path}: ${i.message}` : i.message,
      );
      return `${error.message} ${issues.join('; ')}`;
    }
  }
  return errorMessage(error);
}
