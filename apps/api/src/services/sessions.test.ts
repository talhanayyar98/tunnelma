import { describe, expect, it } from 'vitest';

import { sessionSignals } from './sessions';

const on = { mouse: true, face: true, faceBlendshapes: true };

describe('sessionSignals', () => {
  it('records nothing in course mode, whatever the settings and choices say', () => {
    expect(sessionSignals({ mode: 'course', signals: on }, { mouse: true, face: true })).toEqual({
      mouse: false,
      face: false,
      faceBlendshapes: false,
    });
  });

  it('records in lab mode what the study enables and the participant chose', () => {
    expect(sessionSignals({ mode: 'lab', signals: on }, { mouse: true, face: false })).toEqual({
      mouse: true,
      face: false,
      faceBlendshapes: false,
    });
    const noExpressions = { ...on, faceBlendshapes: false };
    expect(sessionSignals({ mode: 'lab', signals: noExpressions }, { face: true })).toEqual({
      mouse: false,
      face: true,
      faceBlendshapes: false,
    });
    const faceOff = { ...on, face: false };
    expect(sessionSignals({ mode: 'lab', signals: faceOff }, { face: true, mouse: true })).toEqual({
      mouse: true,
      face: false,
      faceBlendshapes: false,
    });
    expect(sessionSignals({ mode: 'lab', signals: on }, null).face).toBe(false);
  });
});
