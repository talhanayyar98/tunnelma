import type { ApiError } from '@tunnelma/shared';
import type { ErrorRequestHandler, RequestHandler, Response } from 'express';

import { HttpError } from './http';

/** Sends an error in the shared `ApiError` shape. */
export function sendError(
  res: Response,
  status: number,
  code: string,
  message: string,
  details?: unknown,
): void {
  const body: ApiError = {
    error: { code, message, ...(details === undefined ? {} : { details }) },
  };
  res.status(status).json(body);
}

export const notFound: RequestHandler = (_req, res) => {
  sendError(res, 404, 'not_found', 'No such route.');
};

/** Last middleware: turns anything thrown into an `ApiError` response. */
export const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  if (error instanceof HttpError) {
    sendError(res, error.status, error.code, error.message, error.details);
    return;
  }
  // Body-parser errors (invalid JSON, body too large) carry a 4xx status.
  const status =
    typeof error === 'object' && error !== null && 'status' in error ? error.status : undefined;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    const code = status === 413 ? 'payload_too_large' : 'bad_request';
    sendError(res, status, code, 'The request could not be read.');
    return;
  }
  console.error('[api] unhandled error:', error);
  sendError(res, 500, 'internal', 'Something went wrong on the server.');
};
