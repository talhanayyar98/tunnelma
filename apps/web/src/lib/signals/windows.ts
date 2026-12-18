/**
 * Lab signals, summarised: per-frame face results and pointer events become one `signal.face` and
 * one `signal.mouse` payload per 5-second window (plan §4, decision 9). Pure, so they are tested
 * without a camera. Adapted from the tutor's per-window eye and mouse aggregation, fed by the
 * study kit's face features and pointer events on the session clock.
 */
import type { PayloadOf } from '@tunnelma/shared';

/** What the face engine found in one frame: numbers only, never an image or landmarks. */
export interface FaceFrame {
  /** Session time of the frame. */
  t: number;
  face: boolean;
  inferenceMs: number;
  /** Mean brightness of the frame, 0–1. */
  brightness: number;
  /** Lid distance over eye width, both eyes averaged; null without a face. */
  openness: number | null;
  /** Iris position along the eye (0 outer corner, 1 inner) and across it, both eyes averaged. */
  irisH: number | null;
  irisV: number | null;
  /** Head pose in degrees. */
  head: { yaw: number; pitch: number; roll: number } | null;
  /** Facial-expression scores by MediaPipe name, only when the study turned them on. */
  blendshapes: Readonly<Record<string, number>> | null;
}

/** Below this openness the eyes count as closed; above the second they are open again. */
const BLINK_CLOSED = 0.12;
const BLINK_OPEN = 0.18;

const mean = (values: readonly number[]): number | undefined =>
  values.length === 0 ? undefined : values.reduce((a, b) => a + b, 0) / values.length;

const std = (values: readonly number[]): number => {
  const m = mean(values);
  if (m === undefined) return 0;
  return Math.sqrt(values.reduce((a, v) => a + (v - m) ** 2, 0) / values.length);
};

const median = (values: readonly number[]): number | undefined => {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
};

const round = (x: number | undefined, places: number): number | undefined =>
  x === undefined ? undefined : Math.round(x * 10 ** places) / 10 ** places;

/** Present keys only: the payloads leave out what a window could not measure. */
function defined<T extends Record<string, unknown>>(row: T): T {
  return Object.fromEntries(Object.entries(row).filter(([, v]) => v !== undefined)) as T;
}

/** Collects face frames and closes a window into a `signal.face` payload. */
export class FaceWindow {
  #start: number;
  #frames: FaceFrame[] = [];
  /** Carried across windows, so a blink split by a window boundary counts once. */
  #eyesOpen = true;

  constructor(start: number) {
    this.#start = start;
  }

  add(frame: FaceFrame): void {
    this.#frames.push(frame);
  }

  /** The window from its start to `end`, and a new one from `end`. */
  take(end: number): PayloadOf<'signal.face'> {
    const frames = this.#frames.filter((f) => f.t >= this.#start && f.t < end);
    const withFace = frames.filter((f) => f.face);
    const seconds = Math.max(1e-3, (end - this.#start) / 1000);

    let blinks = 0;
    for (const f of withFace) {
      if (f.openness === null) continue;
      if (this.#eyesOpen && f.openness < BLINK_CLOSED) {
        blinks += 1;
        this.#eyesOpen = false;
      } else if (!this.#eyesOpen && f.openness > BLINK_OPEN) {
        this.#eyesOpen = true;
      }
    }

    const numbers = (pick: (f: FaceFrame) => number | null | undefined): number[] =>
      withFace.map(pick).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const irisH = numbers((f) => f.irisH);
    const irisV = numbers((f) => f.irisV);
    const heads = withFace.flatMap((f) => (f.head ? [f.head] : []));
    let turned = 0;
    for (let i = 1; i < heads.length; i++) {
      const [a, b] = [heads[i - 1], heads[i]];
      if (a && b) turned += Math.abs(b.yaw - a.yaw) + Math.abs(b.pitch - a.pitch);
    }

    let blendshapes: Record<string, number> | undefined;
    const scored = withFace.flatMap((f) => (f.blendshapes ? [f.blendshapes] : []));
    if (scored.length > 0) {
      blendshapes = {};
      for (const name of Object.keys(scored[0] ?? {})) {
        const m = mean(numbers((f) => f.blendshapes?.[name]));
        if (m !== undefined) blendshapes[name] = Math.min(1, Math.max(0, round(m, 4) ?? 0));
      }
    }

    const payload = defined({
      windowStartMono: Math.max(0, round(this.#start, 3) ?? 0),
      windowMs: Math.min(60_000, Math.max(0, round(end - this.#start, 3) ?? 0)),
      frames: frames.length,
      faceShare: frames.length === 0 ? 0 : (round(withFace.length / frames.length, 4) ?? 0),
      eyeOpenness: round(mean(numbers((f) => f.openness)), 4),
      blinks,
      irisH: round(mean(irisH), 4),
      irisV: round(mean(irisV), 4),
      gazeSpread: irisH.length > 0 ? round(std(irisH) + std(irisV), 4) : undefined,
      headYaw: round(mean(heads.map((h) => h.yaw)), 2),
      headPitch: round(mean(heads.map((h) => h.pitch)), 2),
      headRoll: round(mean(heads.map((h) => h.roll)), 2),
      headMovement: heads.length > 1 ? round(turned / seconds, 2) : undefined,
      brightness: round(mean(frames.map((f) => f.brightness)), 4),
      fps: round(frames.length / seconds, 2) ?? 0,
      inferenceMs: round(median(frames.map((f) => f.inferenceMs)), 2),
      blendshapes,
    });
    this.#start = end;
    this.#frames = this.#frames.filter((f) => f.t >= end);
    return payload;
  }
}

/** Where the pointer is: the areas of the task page, or none of them. */
export type PointerArea = 'task' | 'editor' | 'output' | null;

/** Movement in this slice of the window counts it as not idle. */
const IDLE_BUCKET_MS = 500;
/** A gap between two moves longer than this is a pause, not movement, for the speed. */
const MOVING_GAP_MS = 250;

/** Collects pointer events and closes a window into a `signal.mouse` payload. */
export class MouseWindow {
  #start: number;
  #travel = 0;
  #movingMs = 0;
  #movingPx = 0;
  #clicks = 0;
  #active = new Set<number>();
  #last: { t: number; x: number; y: number } | null = null;
  /** Where the pointer was since `#areaSince`. */
  #area: PointerArea = null;
  #areaSince: number;
  #areaMs = { task: 0, editor: 0, output: 0 };

  constructor(start: number) {
    this.#start = start;
    this.#areaSince = start;
  }

  #enter(t: number, area: PointerArea): void {
    const since = Math.max(this.#areaSince, this.#start);
    if (this.#area && t > since) this.#areaMs[this.#area] += t - since;
    this.#area = area;
    this.#areaSince = t;
  }

  move(t: number, x: number, y: number, area: PointerArea): void {
    if (this.#last) {
      const distance = Math.hypot(x - this.#last.x, y - this.#last.y);
      const dt = t - this.#last.t;
      this.#travel += distance;
      if (dt > 0 && dt <= MOVING_GAP_MS) {
        this.#movingMs += dt;
        this.#movingPx += distance;
      }
      if (distance > 0) this.#active.add(Math.floor((t - this.#start) / IDLE_BUCKET_MS));
    }
    this.#last = { t, x, y };
    this.#enter(t, area);
  }

  press(t: number, area: PointerArea): void {
    this.#clicks += 1;
    this.#enter(t, area);
  }

  /** The pointer left the page. */
  leave(t: number): void {
    this.#last = null;
    this.#enter(t, null);
  }

  /** The window from its start to `end`, and a new one from `end`. */
  take(end: number): PayloadOf<'signal.mouse'> {
    this.#enter(end, this.#area);
    const ms = Math.max(1, end - this.#start);
    const buckets = Math.max(1, Math.ceil(ms / IDLE_BUCKET_MS));
    const share = (part: number): number => Math.min(1, Math.max(0, round(part / ms, 4) ?? 0));
    const payload: PayloadOf<'signal.mouse'> = {
      windowStartMono: Math.max(0, round(this.#start, 3) ?? 0),
      windowMs: Math.min(60_000, Math.max(0, round(end - this.#start, 3) ?? 0)),
      travelPx: round(this.#travel, 1) ?? 0,
      speed: this.#movingMs > 0 ? (round((this.#movingPx / this.#movingMs) * 1000, 1) ?? 0) : 0,
      clicks: this.#clicks,
      idleShare: Math.max(0, round(1 - Math.min(1, this.#active.size / buckets), 4) ?? 0),
      areas: {
        task: share(this.#areaMs.task),
        editor: share(this.#areaMs.editor),
        output: share(this.#areaMs.output),
      },
    };
    this.#start = end;
    this.#travel = 0;
    this.#movingMs = 0;
    this.#movingPx = 0;
    this.#clicks = 0;
    this.#active = new Set();
    this.#areaMs = { task: 0, editor: 0, output: 0 };
    this.#areaSince = end;
    return payload;
  }
}
