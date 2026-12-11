import { z } from 'zod';

/** Every error the API returns has this shape. */
export const ApiError = z.object({
  error: z.object({
    code: z.string().describe('Stable, machine-readable code, such as not_found.'),
    message: z.string().describe('Human-readable explanation.'),
    details: z.unknown().optional().describe('Extra context, such as validation issues.'),
  }),
});
export type ApiError = z.infer<typeof ApiError>;
