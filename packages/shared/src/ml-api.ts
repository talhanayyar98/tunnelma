/** What researchers ask the API about state estimation: the ML service's models and their cards. */
import { z } from 'zod';

import { IsoDateTime } from './ids';
import { ModelId } from './ml';

/** A model the ML service offers, as `GET /ml/models` lists it. */
export const MlModelInfo = z.object({
  id: ModelId,
  mode: z.enum(['course', 'lab']).describe('The mode the model is for.'),
  version: z.string().max(100).describe('First 12 hex digits of the model file’s SHA-256.'),
  synthetic: z
    .boolean()
    .describe('True if trained on synthetic data: it says nothing about real students.'),
  data: z.string().max(2000).describe('What the model was trained on.'),
  trainedAt: IsoDateTime,
  features: z.array(z.string().max(100)).max(200).describe('The features the model reads.'),
  card: z.string().max(100_000).describe('The model card (Markdown).'),
});
export type MlModelInfo = z.infer<typeof MlModelInfo>;

export const MlModelsResponse = z.object({
  available: z.boolean().describe('False when the ML service did not answer.'),
  models: z.array(MlModelInfo),
});
export type MlModelsResponse = z.infer<typeof MlModelsResponse>;
