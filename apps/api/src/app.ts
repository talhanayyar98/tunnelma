import type { HealthResponse, TimeResponse } from '@tunnelma/shared';
import type { TaskSource } from '@tunnelma/tasks';
import express from 'express';
import type { Express } from 'express';
import type { z } from 'zod';

import type { AppConfig, AppContext } from './context';
import type { Database } from './db';
import { errorHandler, notFound } from './errors';
import { rejectCrossSite } from './middleware/auth';
import { authRoutes } from './routes/auth';
import { participantRoutes } from './routes/participants';
import { researchRoutes } from './routes/research';
import { studyRoutes } from './routes/studies';

export interface AppDependencies {
  database: Database;
  tasks: TaskSource[];
  config: AppConfig & { SESSION_TIMEOUT_MINUTES: number };
  /** Clock, replaceable in tests. */
  now?: () => Date;
}

/** Builds the Express app. Dependencies are passed in so tests can replace them. */
export function createApp(deps: AppDependencies): Express {
  const ctx: AppContext = {
    database: deps.database,
    c: deps.database.collections,
    tasks: new Map(deps.tasks.map((task) => [task.id, task])),
    config: deps.config,
    now: deps.now ?? (() => new Date()),
  };

  const app = express();
  app.disable('x-powered-by');
  // The web server forwards /api requests, so the client address comes from X-Forwarded-For.
  app.set('trust proxy', 'loopback, uniquelocal');
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', (_req, res, next) => {
    res.set('cache-control', 'no-store');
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

  app.use('/api', authRoutes(ctx));
  app.use('/api', participantRoutes(ctx, deps.config.SESSION_TIMEOUT_MINUTES));
  app.use('/api', studyRoutes(ctx));
  app.use('/api', researchRoutes(ctx));

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
