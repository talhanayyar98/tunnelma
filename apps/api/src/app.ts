import type { HealthResponse } from '@tunnelma/shared';
import express from 'express';
import type { Express } from 'express';

import { errorHandler, notFound } from './errors';

export interface AppDependencies {
  /** True if the database answers. */
  pingDatabase: () => Promise<boolean>;
}

/** Builds the Express app. Dependencies are passed in so tests can replace them. */
export function createApp(deps: AppDependencies): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', async (_req, res) => {
    const up = await deps.pingDatabase();
    const body: HealthResponse = {
      status: up ? 'ok' : 'degraded',
      database: up ? 'up' : 'down',
      time: new Date().toISOString(),
    };
    res.set('cache-control', 'no-store').json(body);
  });

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
