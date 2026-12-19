/**
 * The API's log: one line per message, JSON for servers (LOG_FORMAT=json, set in the Docker
 * image) or plain text for development.
 *
 * Logs are not covered by withdrawal or retention, so nothing in them may identify a participant:
 * request lines carry the route pattern (`/api/join/:code`), never the URL, body, headers, cookies,
 * tokens or the client's address.
 */
import { randomUUID } from 'node:crypto';

import type { RequestHandler } from 'express';

export type LogLevel = 'info' | 'warn' | 'error';
export type LogFormat = 'json' | 'text';
export type LogFields = Record<string, string | number | boolean | null>;

export interface Logger {
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  /** An error, with its name, message and stack. */
  error(message: string, error?: unknown, fields?: LogFields): void;
}

export interface LoggerOptions {
  format: LogFormat;
  /** Messages below this level are dropped. */
  level?: LogLevel;
  /** Where lines go: stdout for info, stderr for warnings and errors by default. */
  write?: (line: string, level: LogLevel) => void;
  now?: () => Date;
}

const RANK: Record<LogLevel, number> = { info: 0, warn: 1, error: 2 };

function describe(error: unknown): { name: string; message: string; stack?: string } {
  if (error instanceof Error) {
    return { name: error.name, message: error.message, ...(error.stack && { stack: error.stack }) };
  }
  return { name: typeof error, message: String(error) };
}

function writeDefault(line: string, level: LogLevel): void {
  (level === 'info' ? process.stdout : process.stderr).write(`${line}\n`);
}

export function createLogger(options: LoggerOptions): Logger {
  const minimum = RANK[options.level ?? 'info'];
  const write = options.write ?? writeDefault;
  const now = options.now ?? (() => new Date());

  const emit = (level: LogLevel, message: string, fields: LogFields, error?: unknown): void => {
    if (RANK[level] < minimum) return;
    const failure = error === undefined ? undefined : describe(error);
    if (options.format === 'json') {
      const record = {
        time: now().toISOString(),
        level,
        msg: message,
        ...fields,
        ...(failure && { error: failure }),
      };
      write(JSON.stringify(record), level);
      return;
    }
    const pairs = Object.entries(fields).map(([key, value]) => ` ${key}=${String(value)}`);
    const detail = failure ? `: ${failure.stack ?? `${failure.name}: ${failure.message}`}` : '';
    write(`[api] ${message}${pairs.join('')}${detail}`, level);
  };

  return {
    info: (message, fields = {}) => {
      emit('info', message, fields);
    },
    warn: (message, fields = {}) => {
      emit('warn', message, fields);
    },
    error: (message, error, fields = {}) => {
      emit('error', message, fields, error);
    },
  };
}

/** Requests that come every few seconds and only say that things work. */
const QUIET = new Set(['/api/health', '/api/time']);

/**
 * Logs each request when its response is done: an id (also sent as X-Request-Id, so a problem
 * report can name the request), the method, the route pattern, the status and the duration.
 * Successful health and clock requests are not logged.
 */
export function requestLog(log: Logger): RequestHandler {
  return (req, res, next) => {
    const started = performance.now();
    const requestId = randomUUID();
    res.setHeader('x-request-id', requestId);
    res.on('finish', () => {
      // Routers are mounted at /api, so their patterns leave it out; the app's own routes (health,
      // time) include it. A request that matched no route has no pattern.
      // Express types req.route as any; it is the matched Route, whose path is the pattern.
      const matched = req.route as { path: unknown } | undefined;
      const pattern = matched ? String(matched.path) : null;
      const route =
        pattern === null ? '(no route)' : pattern.startsWith('/api') ? pattern : `/api${pattern}`;
      if (res.statusCode < 400 && QUIET.has(route)) return;
      const fields = {
        requestId,
        method: req.method,
        route,
        status: res.statusCode,
        ms: Math.round((performance.now() - started) * 10) / 10,
      };
      if (res.statusCode >= 500) log.warn('request failed', fields);
      else log.info('request', fields);
    });
    next();
  };
}
