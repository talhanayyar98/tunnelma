import type { z } from 'zod';
import { z as zod } from 'zod';

/** An error with an HTTP status and a stable code; the error handler turns it into an ApiError. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

/** Parses a request body or query with a schema, or throws a 400 listing what is wrong. */
export function parse<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new HttpError(400, 'invalid_request', 'The request is not valid.', {
      issues: result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
      summary: zod.prettifyError(result.error),
    });
  }
  return result.data;
}

/** A single route parameter, or a 400 if it is missing. (Wildcard parameters are arrays.) */
export function param(params: Record<string, string | string[]>, name: string): string {
  const value = params[name];
  if (typeof value !== 'string' || value === '') {
    throw new HttpError(400, 'invalid_request', `Missing ${name}.`);
  }
  return value;
}
