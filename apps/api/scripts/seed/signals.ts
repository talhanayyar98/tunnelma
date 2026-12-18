/**
 * Made-up webcam and mouse windows for the lab demo and the lab training data. They follow the
 * same hidden strain as the simulated runs and check-ins: under strain, people blink more, move
 * their head and the mouse more, look away more often and sit less still. These relations are
 * invented for the demo, loosely after the tutor's observations; they are not findings, and a
 * model trained on them learns the seed's rules (see the lab-v1 model card).
 */
import type { PayloadOf } from '@tunnelma/shared';
import { SIGNAL_WINDOW_MS } from '@tunnelma/shared';

import type { Random } from './random';

/** What stays the same for one participant: their eyes, their room and their computer. */
export interface SignalTraits {
  eyeOpenness: number;
  /** Blinks a minute when relaxed. */
  blinkRate: number;
  brightness: number;
  inferenceMs: number;
  fps: number;
  /** How much they move the mouse anyway. */
  mouseScale: number;
}

export function signalTraits(random: Random): SignalTraits {
  return {
    eyeOpenness: random.between(0.26, 0.34),
    blinkRate: random.between(9, 20),
    brightness: random.between(0.3, 0.6),
    inferenceMs: random.between(9, 28),
    fps: random.between(12.5, 15),
    mouseScale: Math.exp(random.normal(0, 0.35)),
  };
}

/** What the simulated participant is doing during the window. */
export interface WindowContext {
  /** Session time the window starts. */
  start: number;
  strain: number;
  /** The tab was hidden: no camera frames reach the engine, no pointer events reach the page. */
  hidden: boolean;
  edits: number;
  runs: number;
  /** A check-in card was answered. */
  checkin: boolean;
}

const clamp = (n: number, min: number, max: number): number => Math.min(max, Math.max(min, n));
const round = (n: number, places: number): number => Math.round(n * 10 ** places) / 10 ** places;

/** Poisson-distributed count (Knuth), for small rates. */
function poisson(random: Random, rate: number): number {
  const limit = Math.exp(-Math.max(0, rate));
  let k = 0;
  let p = random.next();
  while (p > limit) {
    k += 1;
    p *= random.next();
  }
  return k;
}

export function faceWindow(
  random: Random,
  traits: SignalTraits,
  ctx: WindowContext,
): PayloadOf<'signal.face'> {
  const span = { windowStartMono: round(ctx.start, 3), windowMs: SIGNAL_WINDOW_MS };
  if (ctx.hidden) return { ...span, frames: 0, faceShare: 0, blinks: 0, fps: 0 };
  const s = ctx.strain;
  const fps = clamp(traits.fps + random.normal(0, 0.4), 5, 15);
  const frames = Math.round((fps * SIGNAL_WINDOW_MS) / 1000);
  // Now and then they lean out of the picture; under strain, more often.
  const away = random.chance(0.03 + 0.1 * s) ? random.between(0.3, 1) : 0;
  const faceShare = round(clamp(0.99 - away - 0.1 * s * random.next(), 0, 1), 4);
  const base = {
    ...span,
    frames,
    faceShare,
    brightness: round(clamp(traits.brightness + random.normal(0, 0.01), 0, 1), 4),
    fps: round(fps, 2),
    inferenceMs: round(traits.inferenceMs * Math.exp(random.normal(0, 0.1)), 2),
  };
  if (faceShare === 0) return { ...base, blinks: 0 };
  const seconds = (SIGNAL_WINDOW_MS / 1000) * faceShare;
  return {
    ...base,
    eyeOpenness: round(clamp(traits.eyeOpenness - 0.04 * s + random.normal(0, 0.01), 0.05, 0.5), 4),
    blinks: poisson(random, ((traits.blinkRate + 14 * s) * seconds) / 60),
    irisH: round(clamp(0.5 + random.normal(0, 0.03), 0, 1), 4),
    irisV: round(0.1 + random.normal(0, 0.02), 4),
    gazeSpread: round(0.04 + 0.07 * s + Math.abs(random.normal(0, 0.015)), 4),
    headYaw: round(random.normal(0, 4), 2),
    headPitch: round(random.normal(-5, 3), 2),
    headRoll: round(random.normal(0, 2), 2),
    headMovement: round(Math.exp(random.normal(Math.log(3 + 9 * s), 0.35)), 2),
  };
}

export function mouseWindow(
  random: Random,
  traits: SignalTraits,
  ctx: WindowContext,
): PayloadOf<'signal.mouse'> {
  const span = { windowStartMono: round(ctx.start, 3), windowMs: SIGNAL_WINDOW_MS };
  if (ctx.hidden) {
    return {
      ...span,
      travelPx: 0,
      speed: 0,
      clicks: 0,
      idleShare: 1,
      areas: { task: 0, editor: 0, output: 0 },
    };
  }
  const s = ctx.strain;
  const typing = ctx.edits > 0;
  // Typing leaves the mouse mostly still; reading and thinking move it, more so under strain.
  const typical = (typing ? 120 + 350 * s : 350 + 900 * s) * traits.mouseScale;
  const travelPx = round(Math.exp(random.normal(Math.log(typical), 0.5)), 1);
  const idleShare = round(
    clamp((typing ? 0.85 : 0.6) - 0.3 * s + random.normal(0, 0.06), 0.05, 1),
    4,
  );
  const movingSec = Math.max(0.25, (1 - idleShare) * (SIGNAL_WINDOW_MS / 1000));
  const clicks = poisson(random, 0.3 + 1.2 * s) + ctx.runs + (ctx.checkin ? 1 : 0);
  const output = ctx.runs > 0 ? random.between(0.15, 0.35) : random.between(0, 0.05);
  const task = typing ? random.between(0, 0.1) : random.between(0.2, 0.5);
  const editor = clamp(random.between(0.85, 0.98) - output - task, 0, 1);
  return {
    ...span,
    travelPx,
    speed: round(travelPx / movingSec, 1),
    clicks,
    idleShare,
    areas: { task: round(task, 4), editor: round(editor, 4), output: round(output, 4) },
  };
}
