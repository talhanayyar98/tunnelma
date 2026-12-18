import path from 'node:path';

import { DEFAULT_GEMINI_MODEL, LlmModel } from '@tunnelma/shared';
import { z } from 'zod';

/** An empty variable (KEY= in a file, or ${KEY:-} in Compose) counts as unset. */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

const flag = z
  .enum(['true', 'false', '1', '0'])
  .transform((value) => value === 'true' || value === '1');

const Env = z
  .object({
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
    /** Gemini API key. Without it, studies cannot choose Gemini. Never logged or stored. */
    GEMINI_API_KEY: optional(z.string().min(1)),
    /** Model offered for new studies; each study pins its own. */
    GEMINI_MODEL: optional(LlmModel).transform((value) => value ?? DEFAULT_GEMINI_MODEL),
    /** Sent as Gemini's thinking level when set (such as low); otherwise the model's default. */
    GEMINI_THINKING_LEVEL: optional(z.enum(['minimal', 'low', 'medium', 'high'])),
    /** A model with an OpenAI-style chat API, such as http://127.0.0.1:11434/v1 for Ollama. */
    OPENAI_COMPAT_BASE_URL: optional(z.url({ protocol: /^https?$/ })),
    OPENAI_COMPAT_API_KEY: optional(z.string().min(1)),
    OPENAI_COMPAT_MODEL: optional(LlmModel),
    /** Canned replies instead of a real model: for tests and the end-to-end run only. */
    LLM_FAKE: flag.default(false),
    /** The ML service for state estimates (services/ml). It need not be running. */
    ML_URL: optional(z.url({ protocol: /^https?$/ })).transform(
      (value) => value ?? 'http://127.0.0.1:4100',
    ),
    /** json for servers (the Docker image sets it), text for development. */
    LOG_FORMAT: z.enum(['json', 'text']).default('text'),
  })
  .refine((env) => !env.OPENAI_COMPAT_BASE_URL || env.OPENAI_COMPAT_MODEL, {
    error: 'OPENAI_COMPAT_MODEL is needed with OPENAI_COMPAT_BASE_URL',
    path: ['OPENAI_COMPAT_MODEL'],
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
