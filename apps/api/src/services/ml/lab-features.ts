/**
 * The lab-mode signal features (LAB_SIGNAL_FEATURES in packages/shared/src/ml.ts): the last minute
 * of the participant's own webcam and mouse windows. Only lab models read them: estimates.ts and
 * the dataset script compute them for a lab model alone, and the course features never read
 * signal events. In a group, they are always the member's own, like check-ins.
 */
import type { PayloadOf } from '@tunnelma/shared';
import { LAB_SIGNAL_FEATURES } from '@tunnelma/shared';

export type LabSignalFeature = (typeof LAB_SIGNAL_FEATURES)[number];
export type LabSignalFeatures = Record<LabSignalFeature, number>;

export const SIGNAL_EVENT_TYPES = ['signal.face', 'signal.mouse'] as const;

/** How far back the signal features look: windows logged in the minute before the estimate. */
export const SIGNAL_FEATURE_MS = 60_000;

interface Window<T extends (typeof SIGNAL_EVENT_TYPES)[number]> {
  type: T;
  clientMono: number;
  payload: PayloadOf<T>;
}
export type SignalEvent = Window<'signal.face'> | Window<'signal.mouse'>;

const round = (n: number): number => Math.round(n * 10_000) / 10_000;
const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);

/** The weighted mean of the values given, or 0 when there are none (no face, no movement). */
function weighted(pairs: readonly (readonly [number | undefined, number])[]): number {
  const given = pairs.filter((p): p is [number, number] => p[0] !== undefined && p[1] > 0);
  const weight = sum(given.map(([, w]) => w));
  return weight > 0 ? sum(given.map(([v, w]) => v * w)) / weight : 0;
}

/**
 * The signal features from the windows logged in the minute before `at` (session ms); null if
 * there is no webcam window or no mouse window in that minute, for example because the participant
 * agreed to only one of them, or the camera stopped. Face values are means over the frames with a
 * face, and 0 when no face was seen; rates are per minute of windows.
 */
export function labSignalFeatures(
  events: readonly { type: string; clientMono: number }[],
  at: number,
): LabSignalFeatures | null {
  const recent = events.filter(
    (e): e is SignalEvent =>
      (e.type === 'signal.face' || e.type === 'signal.mouse') &&
      e.clientMono >= at - SIGNAL_FEATURE_MS &&
      e.clientMono < at,
  );
  const face = recent.flatMap((e) => (e.type === 'signal.face' ? [e.payload] : []));
  const mouse = recent.flatMap((e) => (e.type === 'signal.mouse' ? [e.payload] : []));
  if (face.length === 0 || mouse.length === 0) return null;
  const minutes = (windows: readonly { windowMs: number }[]): number =>
    Math.max(1e-3, sum(windows.map((w) => w.windowMs)) / 60_000);

  const frames = sum(face.map((w) => w.frames));
  // A window's weight for face values: its frames with a face.
  const seen = (w: PayloadOf<'signal.face'>): number => w.frames * w.faceShare;
  const features: LabSignalFeatures = {
    faceShare: frames > 0 ? sum(face.map(seen)) / frames : 0,
    eyeOpenness: weighted(face.map((w) => [w.eyeOpenness, seen(w)])),
    blinksPerMin: sum(face.map((w) => w.blinks)) / minutes(face),
    gazeSpread: weighted(face.map((w) => [w.gazeSpread, seen(w)])),
    headMovement: weighted(face.map((w) => [w.headMovement, seen(w)])),
    mouseTravel: sum(mouse.map((w) => w.travelPx)) / minutes(mouse),
    mouseSpeed: weighted(mouse.map((w) => [w.speed, (1 - w.idleShare) * w.windowMs])),
    mouseClicks: sum(mouse.map((w) => w.clicks)) / minutes(mouse),
    mouseIdleShare: weighted(mouse.map((w) => [w.idleShare, w.windowMs])),
  };
  return Object.fromEntries(
    LAB_SIGNAL_FEATURES.map((name) => [name, round(features[name])]),
  ) as LabSignalFeatures;
}
