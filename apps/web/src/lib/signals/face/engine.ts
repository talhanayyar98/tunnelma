/**
 * The face engine: MediaPipe FaceLandmarker and the feature extraction, in the face worker. It is
 * bundled into `public/face/face-worker.js` by scripts/face-assets.mjs and never into the app, so
 * MediaPipe's code loads only in lab studies, after the participant agreed to the webcam.
 * Adapted from the study kit's face package, which carried these lessons over from the tutor:
 *
 * - The wasm runtime tolerates neither concurrent init nor close() during a detect call, so the
 *   engine is driven by one serial message queue and close() runs only between frames.
 * - Some cameras (e.g. Continuity Camera) deliver GPU-backed frames the wasm importer aborts on;
 *   drawing through a 2D canvas first normalizes them.
 * - detectForVideo needs strictly increasing timestamps.
 * - A wasm abort mid-session is survivable once: rebuild with the other delegate.
 */
import { FaceLandmarker } from '@mediapipe/tasks-vision';
import type { FaceLandmarkerResult } from '@mediapipe/tasks-vision';

import type { MatrixLayout } from './extract';
import {
  BLENDSHAPE_NAMES,
  blendshapeScores,
  detectLayout,
  eyeFeatures,
  faceBox,
  headPoseFromMatrix,
  meanLuma,
} from './extract';
import type { Delegate, EngineInit, EngineReady, FrameResult } from './protocol';

/** The mean of the values that are numbers, or null. */
function meanOf(values: readonly (number | null | undefined)[]): number | null {
  const numbers = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  return numbers.length ? numbers.reduce((a, b) => a + b, 0) / numbers.length : null;
}

/** MediaPipe needs WebGL even when it computes on the CPU, and only finds out at the first frame. */
function requireWebGl(): void {
  const canvas = new OffscreenCanvas(1, 1);
  const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
  if (!gl) throw new Error('no WebGL');
  gl.getExtension('WEBGL_lose_context')?.loseContext();
}

async function sha256Hex(buf: ArrayBuffer): Promise<string | null> {
  const subtle = (globalThis as { crypto?: { subtle?: SubtleCrypto } }).crypto?.subtle;
  if (!subtle) return null;
  const digest = new Uint8Array(await subtle.digest('SHA-256', buf));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

function context2d(canvas: OffscreenCanvas, readback: boolean): OffscreenCanvasRenderingContext2D {
  const ctx = canvas.getContext('2d', readback ? { willReadFrequently: true } : {});
  if (!ctx) throw new Error('2D canvas context unavailable');
  return ctx;
}

export class Engine {
  readonly #init: EngineInit;
  readonly #model: Uint8Array;
  readonly #note: (text: string) => void;
  #landmarker: FaceLandmarker;
  #delegate: Delegate;
  #recovered = false;
  #lastTs = -1;
  #frameCanvas: OffscreenCanvas | null = null;
  #frameCtx: OffscreenCanvasRenderingContext2D | null = null;
  readonly #lumaCtx: OffscreenCanvasRenderingContext2D;
  #layout: MatrixLayout | null = null;
  #unknownReported = false;

  private constructor(
    init: EngineInit,
    model: Uint8Array,
    landmarker: FaceLandmarker,
    delegate: Delegate,
    note: (t: string) => void,
  ) {
    this.#init = init;
    this.#model = model;
    this.#landmarker = landmarker;
    this.#delegate = delegate;
    this.#note = note;
    this.#lumaCtx = context2d(new OffscreenCanvas(32, 24), true);
  }

  static async create(
    init: EngineInit,
    note: (text: string) => void,
  ): Promise<{ engine: Engine; ready: EngineReady }> {
    const t0 = performance.now();
    requireWebGl();
    const res = await fetch(init.assets.model);
    if (!res.ok) throw new Error(`model download failed: HTTP ${String(res.status)}`);
    const buf = await res.arrayBuffer();
    let modelVerified: boolean | null = null;
    const got = await sha256Hex(buf);
    if (got !== null) {
      if (got !== init.assets.modelSha256) {
        throw new Error(`model checksum mismatch (got ${got.slice(0, 12)}…): run face-assets`);
      }
      modelVerified = true;
    }
    const model = new Uint8Array(buf);
    let delegate = init.delegate;
    let landmarker: FaceLandmarker;
    try {
      landmarker = await Engine.#build(init, model, delegate);
    } catch (error) {
      if (delegate !== 'GPU') throw error;
      note(`GPU delegate failed to initialize (${message(error)}); using CPU`);
      delegate = 'CPU';
      landmarker = await Engine.#build(init, model, delegate);
    }
    const engine = new Engine(init, model, landmarker, delegate, note);
    return { engine, ready: { delegate, initMs: performance.now() - t0, modelVerified } };
  }

  static #build(init: EngineInit, model: Uint8Array, delegate: Delegate): Promise<FaceLandmarker> {
    return FaceLandmarker.createFromOptions(
      { wasmLoaderPath: init.assets.wasmLoader, wasmBinaryPath: init.assets.wasmBinary },
      {
        baseOptions: { modelAssetBuffer: model, delegate },
        runningMode: 'VIDEO',
        numFaces: 1,
        outputFaceBlendshapes: init.blendshapes,
        outputFacialTransformationMatrixes: true,
      },
    );
  }

  /** Analyses one frame and closes it. Throws only if the pipeline failed twice. */
  async process(frame: ImageBitmap, id: number, t: number): Promise<FrameResult> {
    try {
      const w = frame.width;
      const h = frame.height;
      let input: ImageBitmap | OffscreenCanvas = frame;
      if (this.#init.normalize) {
        if (this.#frameCanvas?.width !== w || this.#frameCanvas.height !== h) {
          this.#frameCanvas = new OffscreenCanvas(w, h);
          this.#frameCtx = context2d(this.#frameCanvas, false);
        }
        this.#frameCtx?.drawImage(frame, 0, 0, w, h);
        input = this.#frameCanvas;
      }
      this.#lumaCtx.drawImage(input, 0, 0, 32, 24);
      const brightness = meanLuma(this.#lumaCtx.getImageData(0, 0, 32, 24).data);

      const ts = Math.max(Math.round(t), this.#lastTs + 1, 0);
      this.#lastTs = ts;
      const start = performance.now();
      let result: FaceLandmarkerResult;
      try {
        result = this.#landmarker.detectForVideo(input, ts);
      } catch (error) {
        result = await this.#recover(error, input, ts);
      }
      const inferenceMs = performance.now() - start;
      return this.#extract(id, result, w, h, inferenceMs, brightness);
    } finally {
      frame.close();
    }
  }

  async #recover(
    error: unknown,
    input: ImageBitmap | OffscreenCanvas,
    ts: number,
  ): Promise<FaceLandmarkerResult> {
    if (this.#recovered) throw error;
    this.#recovered = true;
    const next: Delegate = this.#delegate === 'GPU' ? 'CPU' : 'GPU';
    this.#note(`pipeline aborted (${message(error)}); rebuilt once with the ${next} delegate`);
    try {
      this.#landmarker.close();
    } catch {
      // An aborted wasm instance may refuse to close; nothing left to free.
    }
    this.#landmarker = await Engine.#build(this.#init, this.#model, next);
    this.#delegate = next;
    return this.#landmarker.detectForVideo(input, ts + 1);
  }

  #extract(
    id: number,
    r: FaceLandmarkerResult,
    w: number,
    h: number,
    inferenceMs: number,
    brightness: number,
  ): FrameResult {
    const landmarks = r.faceLandmarks[0];
    const result: FrameResult = {
      id,
      face: landmarks !== undefined,
      inferenceMs,
      brightness,
      box: null,
      openness: null,
      irisH: null,
      irisV: null,
      head: null,
      blendshapes: null,
    };
    if (!landmarks) return result;
    result.box = faceBox(landmarks);

    // Per eye: [iris_x, iris_y, iris_h, iris_v, openness]. Along the eye, h runs from the outer
    // to the inner corner, which is opposite ways for the two eyes: the left eye is mirrored so
    // both say where the gaze is, from the subject's right (0) to their left (1).
    const right = eyeFeatures(landmarks, 'right', w, h);
    const left = eyeFeatures(landmarks, 'left', w, h);
    const leftH = left[2];
    result.irisH = meanOf([right[2], leftH === null || leftH === undefined ? null : 1 - leftH]);
    result.irisV = meanOf([right[3], left[3]]);
    result.openness = meanOf([right[4], left[4]]);

    const m = r.facialTransformationMatrixes[0];
    if (m?.data.length === 16) {
      if (!this.#layout) {
        this.#layout = detectLayout(m.data);
        if (this.#layout) this.#note(`transformation matrix layout: ${this.#layout}`);
      }
      if (this.#layout) {
        const pose = headPoseFromMatrix(m.data, this.#layout);
        result.head = { yaw: pose.yaw, pitch: pose.pitch, roll: pose.roll };
      }
    }

    if (this.#init.blendshapes) {
      const categories = r.faceBlendshapes[0]?.categories ?? [];
      const { scores, unknown } = blendshapeScores(categories);
      if (unknown.length && !this.#unknownReported) {
        this.#unknownReported = true;
        this.#note(`unknown blendshape names ignored: ${unknown.join(', ')}`);
      }
      const named: Record<string, number> = {};
      scores.forEach((score, i) => {
        const name = BLENDSHAPE_NAMES[i];
        if (name && name !== '_neutral' && score !== null) named[name] = score;
      });
      result.blendshapes = categories.length ? named : null;
    }
    return result;
  }

  close(): void {
    try {
      this.#landmarker.close();
    } catch {
      // See #recover.
    }
  }
}

function message(error: unknown): string {
  return error instanceof Error
    ? `${error.name}: ${error.message}`.slice(0, 200)
    : String(error).slice(0, 200);
}
