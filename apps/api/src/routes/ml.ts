import type { MlModelsResponse } from '@tunnelma/shared';
import { Router } from 'express';

import type { AppContext } from '../context';
import { requireResearcher } from '../middleware/auth';
import { MlError } from '../services/ml/client';

/** State estimation for researchers: the ML service's models and their cards. */
export function mlRoutes(ctx: AppContext): Router {
  const router = Router();
  const viewer = requireResearcher(ctx.c, 'viewer', ctx.now);

  router.get('/ml/models', viewer, async (_req, res) => {
    let body: MlModelsResponse;
    try {
      body = { available: true, models: await ctx.ml.models() };
    } catch (error) {
      if (!(error instanceof MlError)) throw error;
      body = { available: false, models: [] };
    }
    res.json(body);
  });

  return router;
}
