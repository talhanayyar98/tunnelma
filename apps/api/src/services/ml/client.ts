/**
 * The ML service (services/ml), as the API uses it: the models it offers, and estimates. It only
 * listens on the internal network, answers within a short time limit or counts as down, and is
 * optional: without it estimates are `unknown` and everything else works.
 */
import type { MlModelInfo, StudyMode } from '@tunnelma/shared';
import { MlModelInfo as MlModelInfoSchema, ModelId, modelAllowed } from '@tunnelma/shared';
import { z } from 'zod';

/** How long the API waits for the service. */
export const ML_TIMEOUT_MS = 2_000;

export interface EstimateRequest {
  model: string;
  /** The study's mode: a course study may only ask course models. */
  mode: StudyMode;
  features: Readonly<Record<string, number>>;
}

const Estimate = z.object({
  model: z.object({ id: ModelId, version: z.string().max(100), synthetic: z.boolean() }),
  state: z.enum(['struggling', 'not_struggling']),
  probability: z.number().min(0).max(1),
});
export type Estimate = z.infer<typeof Estimate>;

const ModelList = z.object({ models: z.array(MlModelInfoSchema) });

/** Why there is no answer: the service is down or slow, or refused the request. */
export class MlError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'MlError';
  }
}

export interface MlService {
  models: () => Promise<MlModelInfo[]>;
  estimate: (request: EstimateRequest) => Promise<Estimate>;
}

/** The service is not set up: every call fails, so estimates are `unknown`. */
export const noMlService: MlService = {
  models: () => Promise.reject(new MlError('unavailable', 'No ML service is set up.')),
  estimate: () => Promise.reject(new MlError('unavailable', 'No ML service is set up.')),
};

interface HttpOptions {
  baseUrl: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

/** The ML service over HTTP. */
export function httpMlService(options: HttpOptions): MlService {
  const send = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? ML_TIMEOUT_MS;

  async function call<T>(path: string, schema: z.ZodType<T>, body?: unknown): Promise<T> {
    let response: Response;
    try {
      response = await send(new URL(path, options.baseUrl), {
        method: body === undefined ? 'GET' : 'POST',
        headers: body === undefined ? {} : { 'content-type': 'application/json' },
        body: body === undefined ? null : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const timedOut = error instanceof Error && error.name === 'TimeoutError';
      throw new MlError(
        timedOut ? 'timeout' : 'unavailable',
        timedOut
          ? `The ML service did not answer within ${String(timeoutMs)} ms.`
          : 'The ML service could not be reached.',
      );
    }
    const data: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const parsed = z
        .object({ error: z.object({ code: z.string(), message: z.string() }) })
        .safeParse(data);
      throw parsed.success
        ? new MlError(parsed.data.error.code, parsed.data.error.message.slice(0, 300))
        : new MlError('failed', `The ML service answered ${String(response.status)}.`);
    }
    const parsed = schema.safeParse(data);
    if (!parsed.success)
      throw new MlError('invalid_reply', 'The ML service sent an invalid reply.');
    return parsed.data;
  }

  return {
    models: async () => (await call('/v1/models', ModelList)).models,
    estimate: async (request) => {
      // Course studies never ask lab models, which may read camera and mouse signals.
      if (!modelAllowed(request.model, request.mode)) {
        throw new MlError(
          'model_not_allowed',
          `A ${request.mode} study can’t use the model ${request.model}.`,
        );
      }
      const estimate = await call('/v1/estimate', Estimate, request);
      if (estimate.model.id !== request.model) {
        throw new MlError('invalid_reply', 'The ML service answered for another model.');
      }
      return estimate;
    },
  };
}
