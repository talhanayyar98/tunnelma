import { describe, expect, it } from 'vitest';

import { DEFAULT_CHECKIN_ITEMS } from './checkins';
import {
  BIOMETRIC_FEATURE_PATTERN,
  CHECKIN_FEATURE_ITEMS,
  CHECKIN_FEATURES,
  COURSE_FEATURES,
  LAB_FEATURES,
  LAB_SIGNAL_FEATURES,
  ModelId,
  modelAllowed,
  modelMode,
} from './ml';

describe('the course feature allowlist', () => {
  it('has no name that suggests keystroke timing, the mouse or the face', () => {
    const biometric = COURSE_FEATURES.filter((name) => BIOMETRIC_FEATURE_PATTERN.test(name));
    expect(biometric).toEqual([]);
  });

  it('has one check-in feature per default check-in option, in order', () => {
    expect(CHECKIN_FEATURES).toEqual(
      CHECKIN_FEATURE_ITEMS.map((id) => `checkin${id.charAt(0).toUpperCase()}${id.slice(1)}`),
    );
    expect(CHECKIN_FEATURE_ITEMS).toEqual(DEFAULT_CHECKIN_ITEMS.map((item) => item.id));
  });

  it('has each name once, and lab models add only signal features to it', () => {
    expect(new Set(COURSE_FEATURES).size).toBe(COURSE_FEATURES.length);
    expect(new Set(LAB_FEATURES).size).toBe(LAB_FEATURES.length);
    expect(LAB_FEATURES.slice(0, COURSE_FEATURES.length)).toEqual([...COURSE_FEATURES]);
  });
});

describe('BIOMETRIC_FEATURE_PATTERN', () => {
  it('matches every lab signal feature', () => {
    const missed = LAB_SIGNAL_FEATURES.filter((name) => !BIOMETRIC_FEATURE_PATTERN.test(name));
    expect(missed).toEqual([]);
  });

  it.each([
    'keyIntervalMean',
    'keystrokesPerMin',
    'typingSpeed',
    'mouseTravel',
    'pointerIdle',
    'cursorJitter',
    'faceShare',
    'gazeX',
    'blinkRate',
    'headPitch',
    'eyeOpenness',
    'browDownLeft',
    'mouthSmile',
    'blendshapeJawOpen',
  ])('matches %s', (name) => {
    expect(BIOMETRIC_FEATURE_PATTERN.test(name)).toBe(true);
  });
});

describe('model ids', () => {
  it('start with the mode the model is for', () => {
    expect(ModelId.safeParse('course-v1').success).toBe(true);
    expect(ModelId.safeParse('lab-pilot-2').success).toBe(true);
    expect(ModelId.safeParse('v1').success).toBe(false);
    expect(ModelId.safeParse('Course-v1').success).toBe(false);
    expect(modelMode('course-v1')).toBe('course');
    expect(modelMode('lab-v1')).toBe('lab');
  });

  it('let a course study use only course models', () => {
    expect(modelAllowed('course-v1', 'course')).toBe(true);
    expect(modelAllowed('lab-v1', 'course')).toBe(false);
    expect(modelAllowed('course-v1', 'lab')).toBe(true);
    expect(modelAllowed('lab-v1', 'lab')).toBe(true);
  });
});
