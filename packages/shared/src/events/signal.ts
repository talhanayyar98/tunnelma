/**
 * Biometric signals, lab mode only: summaries of 5-second windows computed in the browser. Never
 * images, landmarks or video. The API refuses them in course mode and without consent.
 */
import { z } from 'zod';

/** Length of a signal window. */
export const SIGNAL_WINDOW_MS = 5_000;

const share = (description: string) => z.number().min(0).max(1).describe(description);
const optionalNumber = (description: string, unit?: string) =>
  z
    .number()
    .optional()
    .meta(unit ? { description, unit } : { description });

const windowShape = {
  windowStartMono: z.number().min(0).meta({
    description: 'Start of the window, in session time (as clientMono).',
    unit: 'ms',
  }),
  windowMs: z
    .number()
    .min(0)
    .max(60_000)
    .meta({ description: 'Length of the window.', unit: 'ms' }),
};

export const SignalFacePayload = z.object({
  ...windowShape,
  frames: z.number().int().min(0).describe('Camera frames analysed in the window.'),
  faceShare: share('Share of the analysed frames in which a face was found.'),
  eyeOpenness: optionalNumber(
    'Mean eye openness: lid distance over eye width, both eyes (about 0.25–0.35 open, near 0 closed). Empty without a face.',
  ),
  blinks: z.number().int().min(0).describe('Blinks: eyes closing after being open.'),
  irisH: optionalNumber(
    "Mean horizontal iris position along the eye, in eye widths, from the subject's right (0) to their left (1), averaged over both eyes; about 0.5 looking straight ahead. Empty without a face.",
  ),
  irisV: optionalNumber(
    'Mean vertical iris position, in eye widths from the corner-to-corner line, positive towards the lower lid. Empty without a face.',
  ),
  gazeSpread: optionalNumber(
    'Spread of the iris positions: standard deviation across frames, horizontal plus vertical. Empty without a face.',
  ),
  headYaw: optionalNumber('Mean head rotation about the vertical axis.', 'degrees'),
  headPitch: optionalNumber('Mean head rotation about the horizontal axis.', 'degrees'),
  headRoll: optionalNumber('Mean head tilt.', 'degrees'),
  headMovement: optionalNumber(
    'Head movement: summed change of yaw and pitch between frames, per second.',
    'degrees/s',
  ),
  brightness: optionalNumber('Mean brightness of the camera image, 0 (black) to 1 (white).'),
  fps: z.number().min(0).meta({ description: 'Frames analysed per second.', unit: 'frames/s' }),
  inferenceMs: optionalNumber('Median time to analyse one frame.', 'ms'),
  blendshapes: z
    .record(z.string(), z.number().min(0).max(1))
    .optional()
    .describe(
      'Mean facial-expression scores by MediaPipe name (JSON). Only in studies that turned them on; empty otherwise.',
    ),
});
export type SignalFacePayload = z.infer<typeof SignalFacePayload>;

export const SignalMousePayload = z.object({
  ...windowShape,
  travelPx: z.number().min(0).meta({ description: 'Distance the pointer moved.', unit: 'px' }),
  speed: z.number().min(0).meta({ description: 'Mean pointer speed while moving.', unit: 'px/s' }),
  clicks: z.number().int().min(0).describe('Clicks (pointer presses).'),
  idleShare: share('Share of the window in which the pointer did not move.'),
  areas: z
    .object({
      task: share('Share of the window with the pointer over the task description.'),
      editor: share('Share of the window with the pointer over the code editor.'),
      output: share('Share of the window with the pointer over the output and test results.'),
    })
    .describe(
      'Where the pointer was. The rest of the window it was elsewhere or outside the page.',
    ),
});
export type SignalMousePayload = z.infer<typeof SignalMousePayload>;
