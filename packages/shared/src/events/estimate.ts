import { z } from 'zod';

import { Id } from '../ids';
import { EstimateState, ModelId } from '../ml';
import { TaskId } from '../tasks';

/**
 * Made by the server: an estimate of the participant's state, at most once a minute while the
 * tasks are on screen, in studies that turn estimation on. Never shown to the participant. It
 * describes the start of a session minute (its clientMono), from the events before it.
 */
export const StateEstimatePayload = z.object({
  estimateId: Id.describe('Id of this estimate.'),
  taskId: TaskId.describe('Task on screen.'),
  model: z.object({
    id: ModelId,
    version: z
      .string()
      .max(100)
      .optional()
      .describe(
        'Version of the model file, as the ML service reports it; empty when the service was not asked or did not answer.',
      ),
    synthetic: z
      .boolean()
      .optional()
      .describe(
        'True if the model was trained on synthetic data: it says nothing about real students. Empty when the service was not asked or did not answer.',
      ),
  }),
  state: EstimateState,
  probability: z
    .number()
    .min(0)
    .max(1)
    .optional()
    .describe('Estimated probability that the participant is struggling; empty if unknown.'),
  features: z
    .record(z.string(), z.number())
    .describe(
      'The feature values sent to the model, or that would have been sent, by name (JSON); see services/ml.',
    ),
  latencyMs: z
    .number()
    .min(0)
    .meta({ description: 'Time the ML service took to answer.', unit: 'ms' }),
  error: z
    .string()
    .max(500)
    .optional()
    .describe(
      'Why there is no estimate: the service not answering or refusing the request, or no_signals when a lab model had no webcam or no mouse window in the last minute. Empty otherwise.',
    ),
});
export type StateEstimatePayload = z.infer<typeof StateEstimatePayload>;
