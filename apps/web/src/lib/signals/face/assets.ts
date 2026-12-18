/**
 * The face engine's files, which `scripts/face-assets.mjs` puts in `public/face/`: the bundled
 * worker, MediaPipe's wasm and the FaceLandmarker model, checked by SHA-256 there and again in
 * the browser. Everything is served by Tunnelma, so participants never contact a CDN or Google.
 */
import model from './model.json';

/** The audited MediaPipe version: its calls to Google are blocked by the worker's egress guard. */
export const MEDIAPIPE_VERSION = model.mediapipe;

/** FaceLandmarker (float16, version 1), pinned by URL and SHA-256. */
export const MODEL = { url: model.url, sha256: model.sha256, bytes: model.bytes };

export const FACE_ASSETS_PATH = '/face/';

export const ASSET_FILES = {
  /** Classic worker: MediaPipe, the extractors and the egress guard, bundled. */
  worker: 'face-worker.js',
  wasmLoader: 'vision_wasm_internal.js',
  wasmBinary: 'vision_wasm_internal.wasm',
  model: 'face_landmarker.task',
} as const;

export interface ResolvedAssets {
  worker: string;
  wasmLoader: string;
  wasmBinary: string;
  model: string;
  modelSha256: string;
}

/** Absolute URLs of the files, on this site. */
export function faceAssets(origin: string): ResolvedAssets {
  const url = (file: string): string => new URL(`${FACE_ASSETS_PATH}${file}`, origin).href;
  return {
    worker: url(ASSET_FILES.worker),
    wasmLoader: url(ASSET_FILES.wasmLoader),
    wasmBinary: url(ASSET_FILES.wasmBinary),
    model: url(ASSET_FILES.model),
    modelSha256: MODEL.sha256,
  };
}
