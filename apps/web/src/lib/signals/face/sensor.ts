/**
 * The face sensor on the page. Camera frames go, one at a time, to the face worker as bitmaps it
 * closes after use; only the numbers it finds come back. They are summarised every 5 s into
 * `signal.face` events. The picture is never stored, drawn anywhere but the camera check's
 * preview, or sent. Adapted from the study kit's face sensor, with the worker as the only engine.
 */
import { SIGNAL_WINDOW_MS } from '@tunnelma/shared';

import type { SignalSink } from '../sink';
import { MIN_LAST_WINDOW_MS } from '../sink';
import { FaceWindow } from '../windows';
import { faceAssets } from './assets';
import { openCamera, playVideo, requireWebGl } from './camera';
import type { EngineInit, EngineReady, FrameResult, FromEngine, ToEngine } from './protocol';

/** Frames analysed per second: enough to see most blinks, light enough for older laptops. */
export const FACE_FPS = 15;
const CAMERA = { width: 640, height: 480, frameRate: 30 };
const INIT_TIMEOUT_MS = 60_000;
const CLOSE_TIMEOUT_MS = 3_000;

/** A sensor error with a `code` for the camera check's advice. */
export class FaceError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'FaceError';
  }
}

function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : 'engine';
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export interface FaceSensorOptions {
  /** Expression scores too: only in studies that turned them on. */
  blendshapes: boolean;
  /** Told once if the camera or the engine stops working after the start. */
  onProblem?: (message: string) => void;
  /** Cancels opening, e.g. when the participant leaves the camera check. */
  signal?: AbortSignal;
}

export class FaceSensor {
  readonly stream: MediaStream;
  readonly ready: EngineReady;
  readonly #video: HTMLVideoElement;
  readonly #worker: Worker;
  readonly #onProblem: (message: string) => void;
  readonly #listeners = new Set<(result: FrameResult) => void>();
  readonly #pending = new Map<number, number>();
  #closed: ((blocked: string[]) => void) | null = null;
  #frameId = 0;
  #inFlight = false;
  #lastFrame: number | null = null;
  #failed = false;
  #stopped = false;
  #stopLoop: () => void = () => undefined;
  #sink: SignalSink | null = null;
  #summary: FaceWindow | null = null;
  #windowStart = 0;
  #timer: ReturnType<typeof setInterval> | undefined;

  private constructor(
    stream: MediaStream,
    video: HTMLVideoElement,
    worker: Worker,
    ready: EngineReady,
    onProblem: (message: string) => void,
  ) {
    this.stream = stream;
    this.#video = video;
    this.#worker = worker;
    this.ready = ready;
    this.#onProblem = onProblem;
  }

  /**
   * Opens the camera (the browser asks the participant first) and starts the face engine. Throws
   * a FaceError whose code says what went wrong; nothing is left running then.
   */
  static async open(options: FaceSensorOptions): Promise<FaceSensor> {
    const { signal } = options;
    if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') {
      throw new FaceError('unsupported', 'this browser cannot run the face engine');
    }
    try {
      requireWebGl();
    } catch (error) {
      throw new FaceError(errorCode(error), messageOf(error));
    }
    let stream: MediaStream;
    try {
      stream = await openCamera(CAMERA);
    } catch (error) {
      throw new FaceError(errorCode(error), messageOf(error));
    }
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    let worker: Worker | null = null;
    try {
      if (signal?.aborted) throw new FaceError('cancelled', 'cancelled');
      await playVideo(video, signal ?? new AbortController().signal);
      worker = new Worker(faceAssets(window.location.origin).worker);
      const ready = await startEngine(worker, {
        assets: faceAssets(window.location.origin),
        delegate: 'CPU',
        blendshapes: options.blendshapes,
        normalize: true,
      });
      if (signal?.aborted) throw new FaceError('cancelled', 'cancelled');
      const sensor = new FaceSensor(stream, video, worker, ready, (message) => {
        options.onProblem?.(message);
      });
      sensor.#start();
      return sensor;
    } catch (error) {
      worker?.terminate();
      for (const track of stream.getTracks()) track.stop();
      video.srcObject = null;
      throw error instanceof FaceError ? error : new FaceError(errorCode(error), messageOf(error));
    }
  }

  /** Each analysed frame, for the camera check's "face found" line. Returns an unsubscribe. */
  subscribe(listener: (result: FrameResult) => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Starts sending 5-second windows to the sink (once the tasks are on screen). */
  record(sink: SignalSink): void {
    if (this.#sink || this.#stopped) return;
    this.#sink = sink;
    this.#windowStart = sink.now();
    this.#summary = new FaceWindow(this.#windowStart);
    this.#timer = setInterval(() => {
      this.#take(sink.now());
    }, SIGNAL_WINDOW_MS);
  }

  /** Stops the camera and the engine; sends the last window. Resolves with blocked requests. */
  async stop(): Promise<string[]> {
    if (this.#stopped) return [];
    this.#stopped = true;
    clearInterval(this.#timer);
    this.#stopLoop();
    for (const track of this.stream.getTracks()) track.stop();
    this.#video.srcObject = null;
    // Let a frame in flight finish, so the last window has it.
    for (let i = 0; i < 50 && this.#inFlight; i++) await sleep(10);
    const end = this.#sink?.now();
    if (end !== undefined && end - this.#windowStart >= MIN_LAST_WINDOW_MS) this.#take(end);
    this.#listeners.clear();
    if (this.#failed) {
      this.#worker.terminate();
      return [];
    }
    const blocked = await Promise.race([
      new Promise<string[]>((resolve) => {
        this.#closed = resolve;
        this.#post({ type: 'close' });
      }),
      sleep(CLOSE_TIMEOUT_MS).then(() => []),
    ]);
    this.#worker.terminate();
    return blocked;
  }

  #take(end: number): void {
    if (!this.#sink || !this.#summary || this.#failed) return;
    this.#windowStart = end;
    this.#sink.log('signal.face', this.#summary.take(end));
  }

  #post(message: ToEngine, transfer: Transferable[] = []): void {
    this.#worker.postMessage(message, transfer);
  }

  #fail(message: string): void {
    if (this.#failed) return;
    this.#failed = true;
    this.#stopLoop();
    for (const track of this.stream.getTracks()) track.stop();
    this.#onProblem(message);
  }

  #start(): void {
    this.#worker.onmessage = (e: MessageEvent<FromEngine>) => {
      const m = e.data;
      if (m.type === 'result') this.#result(m.result);
      else if (m.type === 'fatal') this.#fail(`the face engine stopped: ${m.message}`);
      else if (m.type === 'closed') this.#closed?.(m.blocked);
    };
    this.#worker.onerror = (e) => {
      e.preventDefault();
      this.#fail(`the face engine stopped: ${e.message || 'worker error'}`);
    };
    this.stream.getVideoTracks()[0]?.addEventListener('ended', () => {
      if (!this.#stopped) this.#fail('the camera was disconnected');
    });
    this.#stopLoop = frameLoop(this.#video, (perfTs) => {
      this.#frame(perfTs);
    });
  }

  #frame(perfTs: number): void {
    if (this.#failed || this.#stopped || this.#inFlight) return;
    if (this.#lastFrame !== null && perfTs - this.#lastFrame < (1000 / FACE_FPS) * 0.75) return;
    this.#lastFrame = perfTs;
    this.#inFlight = true;
    const id = this.#frameId++;
    // Session time of the frame: now, less how long ago the camera delivered it.
    const t = this.#sink ? this.#sink.now() - (performance.now() - perfTs) : 0;
    this.#pending.set(id, t);
    createImageBitmap(this.#video).then(
      (bitmap) => {
        if (this.#failed || this.#stopped) {
          bitmap.close();
          this.#pending.delete(id);
          this.#inFlight = false;
          return;
        }
        this.#post({ type: 'frame', id, t, frame: bitmap }, [bitmap]);
      },
      () => {
        // No picture yet (the video is between frames): skip this one.
        this.#pending.delete(id);
        this.#inFlight = false;
      },
    );
  }

  #result(result: FrameResult): void {
    const t = this.#pending.get(result.id);
    this.#pending.delete(result.id);
    this.#inFlight = false;
    if (t === undefined || result.failed) return;
    for (const listener of this.#listeners) listener(result);
    if (this.#sink) {
      this.#summary?.add({
        t,
        face: result.face,
        inferenceMs: result.inferenceMs,
        brightness: result.brightness,
        openness: result.openness,
        irisH: result.irisH,
        irisV: result.irisV,
        head: result.head,
        blendshapes: result.blendshapes,
      });
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Sends `init` and waits for `ready`, or for the worker to fail. */
function startEngine(worker: Worker, init: EngineInit): Promise<EngineReady> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new FaceError('engine', 'the face engine took too long to start'));
    }, INIT_TIMEOUT_MS);
    worker.onmessage = (e: MessageEvent<FromEngine>) => {
      const m = e.data;
      if (m.type === 'ready') {
        clearTimeout(timer);
        resolve(m.ready);
      } else if (m.type === 'fatal') {
        clearTimeout(timer);
        reject(new FaceError('engine', `the face engine could not start: ${m.message}`));
      }
    };
    worker.onerror = (e) => {
      e.preventDefault();
      clearTimeout(timer);
      reject(new FaceError('engine', `the face engine could not load: ${e.message || 'error'}`));
    };
    const message: ToEngine = { type: 'init', init };
    worker.postMessage(message);
  });
}

/**
 * Calls back once per new camera frame with its time (performance.now() scale): from the frame's
 * capture time where the browser gives a plausible one, else when it was presented.
 */
function frameLoop(video: HTMLVideoElement, onFrame: (perfTs: number) => void): () => void {
  let stopped = false;
  // Typed as always present, but missing in older Firefox and Safari.
  const withCallback = video as Partial<Pick<HTMLVideoElement, 'requestVideoFrameCallback'>>;
  if (typeof withCallback.requestVideoFrameCallback === 'function') {
    const tick = (now: number, meta: VideoFrameCallbackMetadata): void => {
      if (stopped) return;
      const capture = meta.captureTime;
      onFrame(capture !== undefined && capture <= now + 1 && capture > now - 1000 ? capture : now);
      video.requestVideoFrameCallback(tick);
    };
    video.requestVideoFrameCallback(tick);
  } else {
    let lastTime = -1;
    const poll = (ts: number): void => {
      if (stopped) return;
      if (video.currentTime !== lastTime && video.readyState >= 2) {
        lastTime = video.currentTime;
        onFrame(ts);
      }
      requestAnimationFrame(poll);
    };
    requestAnimationFrame(poll);
  }
  return () => {
    stopped = true;
  };
}
