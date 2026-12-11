import { z } from 'zod';

/** Response of `GET /api/health`: is the API running, and can it reach MongoDB? */
export const HealthResponse = z.object({
  status: z
    .enum(['ok', 'degraded'])
    .describe('ok: everything works. degraded: the API runs but cannot reach the database.'),
  database: z.enum(['up', 'down']).describe('Whether the last database ping succeeded.'),
  time: z.iso.datetime().describe('Server time, ISO 8601 in UTC.'),
});
export type HealthResponse = z.infer<typeof HealthResponse>;
