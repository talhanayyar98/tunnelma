/** Messages between the page and the face worker. Only numbers come back: never an image. */
import type { ResolvedAssets } from './assets';

export type Delegate = 'CPU' | 'GPU';

export interface EngineInit {
  assets: ResolvedAssets;
  delegate: Delegate;
  /** Facial-expression scores too: only in studies that turned them on. */
  blendshapes: boolean;
  /** Draw every frame through a 2D canvas first (normalizes unusual camera frame formats). */
  normalize: boolean;
}

export interface EngineReady {
  /** The delegate in use, after any fallback. */
  delegate: Delegate;
  initMs: number;
  /** True if the model's SHA-256 matched; null if the browser could not check it. */
  modelVerified: boolean | null;
}

/** What the engine found in one frame. */
export interface FrameResult {
  id: number;
  face: boolean;
  inferenceMs: number;
  /** Mean brightness of the frame, 0–1. */
  brightness: number;
  /** `[centre x, centre y, width]` of the face, 0–1: for the camera check's framing help only. */
  box: [number, number, number] | null;
  /** Lid distance over eye width, both eyes averaged. */
  openness: number | null;
  /** Horizontal gaze: the iris across the eye from the subject's right (0) to their left (1). */
  irisH: number | null;
  /** Vertical: the iris below the corner-to-corner line, in eye widths. */
  irisV: number | null;
  head: { yaw: number; pitch: number; roll: number } | null;
  blendshapes: Record<string, number> | null;
  /** The engine failed and this frame was not analysed. */
  failed?: true;
}

export type ToEngine =
  | { type: 'init'; init: EngineInit }
  | { type: 'frame'; id: number; t: number; frame: ImageBitmap }
  | { type: 'close' };

export type FromEngine =
  | { type: 'ready'; ready: EngineReady }
  | { type: 'result'; result: FrameResult }
  | { type: 'note'; text: string }
  | { type: 'fatal'; message: string }
  | { type: 'closed'; blocked: string[] };
