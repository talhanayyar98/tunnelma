import type { HealthResponse, TimeResponse } from '@tunnelma/shared';
import express from 'express';
import type { Express } from 'express';
import type { z } from 'zod';

import { Background } from './background';
import type { AppConfig, AppContext } from './context';
import type { Database } from './db';
import { errorHandler, notFound } from './errors';
import type { LiveNotifier } from './live/hub';
import { HttpError } from './http';
import type { Logger } from './log';
import { createLogger, requestLog } from './log';
import type { LlmProviders } from './services/llm/provider';
import type { MlService } from './services/ml/client';
import { noMlService } from './services/ml/client';
import { rejectCrossSite } from './middleware/auth';
import { authRoutes } from './routes/auth';
import { groupRoutes } from './routes/groups';
import { llmRoutes } from './routes/llm';
import { mlRoutes } from './routes/ml';
import { participantRoutes } from './routes/participants';
import { questionnaireRoutes } from './routes/questionnaires';
import { researchRoutes } from './routes/research';
import { researcherRoutes } from './routes/researchers';
import { studyRoutes } from './routes/studies';
import { taskSetRoutes } from './routes/task-sets';
import { taskRoutes } from './routes/tasks';

export interface AppDependencies {
  database: Database;
  config: AppConfig & { SESSION_TIMEOUT_MINUTES: number };
  /** Clock, replaceable in tests. */
  now?: () => Date;
  /** False while the database is being brought up to date; requests then get 503. */
  ready?: () => boolean;
  /** The live connection; tests without one get a stand-in that does nothing. */
  live?: LiveNotifier;
  /** Language models for generated hints; none by default. */
  llm?: LlmProviders;
  /** The ML service for state estimates; by default none, so estimates are `unknown`. */
  ml?: MlService;
  /** Tracks work that goes on after a response; tests wait for it. */
  background?: Background;
  /** The log; by default warnings and errors as text, which is what tests want to see. */
  log?: Logger;
}

/** Builds the Express app. Dependencies are passed in so tests can replace them. */
export function createApp(deps: AppDependencies): Express {
  const log = deps.log ?? createLogger({ format: 'text', level: 'warn' });
  const ctx: AppContext = {
    database: deps.database,
    c: deps.database.collections,
    config: deps.config,
    now: deps.now ?? (() => new Date()),
    live: deps.live ?? {
      sessionEnded: () => undefined,
      participantWithdrawn: () => undefined,
    },
    llm: deps.llm ?? {},
    ml: deps.ml ?? noMlService,
    background: deps.background ?? new Background(log),
    log,
  };

  const app = express();
  app.disable('x-powered-by');
  app.use(requestLog(log));
  // The web server forwards /api requests, so the client address comes from X-Forwarded-For.
  app.set('trust proxy', 'loopback, uniquelocal');
  app.use(express.json({ limit: '1mb' }));
  // Responses hold research data: never cached, and never read as anything but what they say.
  app.use('/api', (_req, res, next) => {
    res.set({ 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    next();
  });
  app.use('/api', rejectCrossSite);

  app.get('/api/health', async (_req, res) => {
    const up = await ctx.database.ping();
    const body: HealthResponse = {
      status: up ? 'ok' : 'degraded',
      database: up ? 'up' : 'down',
      time: new Date().toISOString(),
    };
    res.json(body);
  });

  // Server wall-clock time for clock sync. performance.timeOrigin + now() has sub-ms precision.
  app.get('/api/time', (_req, res) => {
    const body: z.infer<typeof TimeResponse> = {
      serverTime: performance.timeOrigin + performance.now(),
    };
    res.json(body);
  });

  // Everything else waits until migrations have run, so no request sees half-migrated data.
  const ready = deps.ready ?? (() => true);
  app.use('/api', (_req, _res, next) => {
    if (!ready()) {
      throw new HttpError(503, 'starting', 'Tunnelma is starting. Try again in a moment.');
    }
    next();
  });

  app.use('/api', authRoutes(ctx));
  app.use('/api', researcherRoutes(ctx));
  app.use('/api', participantRoutes(ctx, deps.config.SESSION_TIMEOUT_MINUTES));
  app.use('/api', studyRoutes(ctx));
  app.use('/api', questionnaireRoutes(ctx));
  app.use('/api', researchRoutes(ctx));
  app.use('/api', groupRoutes(ctx));
  app.use('/api', taskRoutes(ctx));
  app.use('/api', taskSetRoutes(ctx));
  app.use('/api', llmRoutes(ctx));
  app.use('/api', mlRoutes(ctx));

  app.use(notFound);
  app.use(errorHandler(log));
  return app;
}
