import { readFileSync } from 'node:fs';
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

/**
 * Settings that may come from a file instead, named in NAME_FILE: how Docker secrets reach the
 * API, so the values do not show in `docker inspect` or the process environment.
 */
export const FILE_SETTINGS = ['MONGODB_URI', 'GEMINI_API_KEY', 'OPENAI_COMPAT_API_KEY'] as const;

/** Replaces each NAME_FILE with the file's contents as NAME. An empty file counts as unset. */
function readFileSettings(
  env: NodeJS.ProcessEnv,
  readFile: (file: string) => string,
): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = { ...env };
  const problems: string[] = [];
  for (const name of FILE_SETTINGS) {
    const file = env[`${name}_FILE`];
    if (file === undefined || file === '') continue;
    if (env[name] !== undefined && env[name] !== '') {
      problems.push(`✖ Set ${name} or ${name}_FILE, not both.`);
      continue;
    }
    try {
      out[name] = readFile(file).trim();
    } catch (error) {
      problems.push(
        `✖ ${name}_FILE: cannot read ${file} (${error instanceof Error ? error.message : String(error)}).`,
      );
    }
  }
  if (problems.length > 0) throw new Error(`Invalid environment:\n${problems.join('\n')}`);
  return out;
}

/** Reads the API's settings from the environment. Throws with every problem listed. */
export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  readFile: (file: string) => string = (file) => readFileSync(file, 'utf8'),
): Config {
  const parsed = Env.safeParse(readFileSettings(env, readFile));
  if (!parsed.success) {
    throw new Error(`Invalid environment:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}
