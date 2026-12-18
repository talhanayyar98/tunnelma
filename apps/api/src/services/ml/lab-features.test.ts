import type { PayloadOf } from '@tunnelma/shared';
import { LAB_SIGNAL_FEATURES } from '@tunnelma/shared';
import { describe, expect, it } from 'vitest';

import { labSignalFeatures } from './lab-features';

const face = (
  clientMono: number,
  payload: Partial<PayloadOf<'signal.face'>> = {},
): { type: 'signal.face'; clientMono: number; payload: PayloadOf<'signal.face'> } => ({
  type: 'signal.face',
  clientMono,
  payload: {
    windowStartMono: clientMono - 5_000,
    windowMs: 5_000,
    frames: 50,
    faceShare: 1,
    blinks: 1,
    fps: 10,
    ...payload,
  },
});

const mouse = (
  clientMono: number,
  payload: Partial<PayloadOf<'signal.mouse'>> = {},
): { type: 'signal.mouse'; clientMono: number; payload: PayloadOf<'signal.mouse'> } => ({
  type: 'signal.mouse',
  clientMono,
  payload: {
    windowStartMono: clientMono - 5_000,
    windowMs: 5_000,
    travelPx: 100,
    speed: 200,
    clicks: 0,
    idleShare: 0.5,
    areas: { task: 0, editor: 1, output: 0 },
    ...payload,
  },
});

const AT = 180_000;

describe('labSignalFeatures', () => {
  it('reads the windows logged in the minute before, and needs both kinds', () => {
    expect(labSignalFeatures([face(AT - 1_000)], AT)).toBeNull();
    expect(labSignalFeatures([mouse(AT - 1_000)], AT)).toBeNull();
    // Older than a minute, or not before the estimate: not read.
    expect(labSignalFeatures([face(AT - 60_001), mouse(AT)], AT)).toBeNull();
    const features = labSignalFeatures(
      [face(AT - 60_000), mouse(AT - 1), { type: 'code.run', clientMono: AT - 5 }],
      AT,
    );
    expect(Object.keys(features ?? {})).toEqual([...LAB_SIGNAL_FEATURES]);
  });

  it('weighs face values by the frames with a face, and gives rates per minute', () => {
    const features = labSignalFeatures(
      [
        face(AT - 6_000, {
          faceShare: 1,
          eyeOpenness: 0.3,
          blinks: 2,
          gazeSpread: 0.1,
          headMovement: 4,
        }),
        face(AT - 1_000, {
          faceShare: 0.5,
          eyeOpenness: 0.2,
          blinks: 1,
          gazeSpread: 0.2,
          headMovement: 8,
        }),
        mouse(AT - 6_000, { travelPx: 300, speed: 100, clicks: 1, idleShare: 0.5 }),
        mouse(AT - 1_000, { travelPx: 0, speed: 0, clicks: 0, idleShare: 1 }),
      ],
      AT,
    );
    expect(features).toEqual({
      faceShare: 0.75,
      eyeOpenness: 0.2667,
      blinksPerMin: 18,
      gazeSpread: 0.1333,
      headMovement: 5.3333,
      // 300 px and 1 click in 10 s of windows; speed only from the window with movement.
      mouseTravel: 1800,
      mouseSpeed: 100,
      mouseClicks: 6,
      mouseIdleShare: 0.75,
    });
  });

  it('gives 0 for face values when no face was seen, as in a hidden tab', () => {
    const features = labSignalFeatures(
      [face(AT - 1_000, { frames: 0, faceShare: 0, blinks: 0, fps: 0 }), mouse(AT - 1_000)],
      AT,
    );
    expect(features).toMatchObject({
      faceShare: 0,
      eyeOpenness: 0,
      blinksPerMin: 0,
      gazeSpread: 0,
      headMovement: 0,
    });
  });
});
