/**
 * State estimation: which model a study uses, and the features each kind of model may read.
 *
 * Course-mode models read task-level events only (docs/ethics/biometrics.md): runs, errors, test
 * results, pauses counted in whole minutes, hints and check-in answers. Never typing timing or the
 * mouse. COURSE_FEATURES is that allowlist; services/ml gets a generated copy and refuses any
 * course model or request with a feature outside it.
 */
import { z } from 'zod';

import type { StudyMode } from './entities';

/** A model id starts with the mode it is for: course-v1, lab-v1. */
export const ModelId = z
  .string()
  .regex(/^(course|lab)-[a-z0-9]+(-[a-z0-9]+)*$/, 'Starts with course- or lab-.')
  .max(60)
  .describe('Model id; it starts with the mode the model is for (course- or lab-).');
export type ModelId = z.infer<typeof ModelId>;

/** The mode a model is for, read from its id. */
export function modelMode(id: string): StudyMode {
  return id.startsWith('lab-') ? 'lab' : 'course';
}

/** Whether a study in this mode may use the model: course studies only course models. */
export function modelAllowed(id: string, mode: StudyMode): boolean {
  return mode === 'lab' || modelMode(id) === 'course';
}

export const EstimationSettings = z.object({
  model: ModelId.describe('Model that estimates the participant’s state once a minute.'),
});
export type EstimationSettings = z.infer<typeof EstimationSettings>;

export const EstimateState = z
  .enum(['struggling', 'not_struggling', 'unknown'])
  .describe(
    'struggling: the model expects a frustrated or confused check-in answer. not_struggling: any other. unknown: no estimate, because the ML service did not answer or refused the request, or a lab model had no webcam or no mouse window in the last minute (see the error).',
  );
export type EstimateState = z.infer<typeof EstimateState>;

/** Check-in options that count as struggling, for the label and the estimate. */
export const STRUGGLING_ANSWERS: readonly string[] = ['frustrated', 'confused'];

/** Check-in options with a feature column of their own: the default options. */
export const CHECKIN_FEATURE_ITEMS = [
  'engaged',
  'confused',
  'frustrated',
  'bored',
  'curious',
  'neutral',
] as const;

/** The check-in features: 1 for the last answer in the last 15 minutes, 0 for the others. */
export const CHECKIN_FEATURES = [
  'checkinEngaged',
  'checkinConfused',
  'checkinFrustrated',
  'checkinBored',
  'checkinCurious',
  'checkinNeutral',
] as const satisfies readonly `checkin${Capitalize<(typeof CHECKIN_FEATURE_ITEMS)[number]>}`[];

/**
 * Features of course-mode models, in order. Time is counted in whole minutes, so no timing finer
 * than a minute enters a model (the data protection officer's question 2 in the biometrics note).
 */
export const COURSE_FEATURES = [
  'minutesOnTask',
  'runs5m',
  'failedRuns5m',
  'errorRuns5m',
  'failedRunsInARow',
  'lastPassShare',
  'bestPassShare',
  'minutesSinceRun',
  'idleMinutesAfterFail',
  'editMinutes5m',
  'hiddenMinutes5m',
  'hintsOnTask',
  ...CHECKIN_FEATURES,
] as const;
export type CourseFeature = (typeof COURSE_FEATURES)[number];

/** Features lab-mode models add: the last minute of face and mouse windows. */
export const LAB_SIGNAL_FEATURES = [
  'faceShare',
  'eyeOpenness',
  'blinksPerMin',
  'gazeSpread',
  'headMovement',
  'mouseTravel',
  'mouseSpeed',
  'mouseClicks',
  'mouseIdleShare',
] as const;

export const LAB_FEATURES = [...COURSE_FEATURES, ...LAB_SIGNAL_FEATURES] as const;

/**
 * Names that suggest keystroke timing, the mouse or the face. No course feature may match; the
 * ML service applies the same pattern.
 */
export const BIOMETRIC_FEATURE_PATTERN =
  /key|typing|stroke|mouse|pointer|cursor|face|gaze|blink|head|eye|iris|brow|mouth|smile|blendshape/i;

/** Minutes of recent activity the windowed features look at. */
export const FEATURE_WINDOW_MINUTES = 5;

/** How far back the check-in features look for the last answer, in minutes. */
export const CHECKIN_FEATURE_MINUTES = 15;

/** Minutes since a run, or idle after a failed one, count up to this. */
export const FEATURE_MINUTES_CAP = 10;
