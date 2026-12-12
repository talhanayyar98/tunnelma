import path from 'node:path';

import { z } from 'zod';

const flag = z
  .enum(['true', 'false', '1', '0'])
  .transform((value) => value === 'true' || value === '1');

const Env = z.object({
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  MONGODB_URI: z
    .string()
    .regex(/^mongodb(\+srv)?:\/\//, 'must start with mongodb:// or mongodb+srv://')
    .default('mongodb://127.0.0.1:27018/tunnelma'),
  /** Folder with the bundled task files, imported on first start. The default works from apps/api. */
  TASKS_DIR: z.string().min(1).default(path.resolve('../../packages/tasks/tasks')),
  /** Send the login cookie only over https. Turn on whenever the site is served over https. */
  COOKIE_SECURE: flag.default(false),
  /** How long a researcher stays logged in. */
  LOGIN_HOURS: z.coerce
    .number()
    .int()
    .min(1)
    .max(24 * 30)
    .default(12),
  /** A session with no events for this long is ended with reason "timeout". */
  SESSION_TIMEOUT_MINUTES: z.coerce
    .number()
    .int()
    .min(5)
    .max(24 * 60)
    .default(120),
});

export type Config = z.infer<typeof Env>;

/** Reads the API's settings from the environment. Throws with every problem listed. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = Env.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid environment:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}
