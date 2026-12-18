import { SignalFacePayload, SignalMousePayload } from '@tunnelma/shared';
import { describe, expect, it } from 'vitest';

import type { FaceFrame } from './windows';
import { FaceWindow, MouseWindow } from './windows';

const frame = (t: number, over: Partial<FaceFrame> = {}): FaceFrame => ({
  t,
  face: true,
  inferenceMs: 10,
  brightness: 0.5,
  openness: 0.3,
  irisH: 0.5,
  irisV: 0,
  head: { yaw: 0, pitch: 0, roll: 0 },
  blendshapes: null,
  ...over,
});

describe('FaceWindow', () => {
  it('summarises a window of frames', () => {
    const w = new FaceWindow(0);
    // 10 frames in 5 s: two without a face, one blink (closed, then open again).
    const openness = [0.3, 0.3, 0.05, 0.25, 0.3, 0.3, 0.3, 0.3];
    openness.forEach((o, i) => {
      w.add(
        frame(i * 500, {
          openness: o,
          irisH: i % 2 ? 0.4 : 0.6,
          head: { yaw: i, pitch: 0, roll: 2 },
        }),
      );
    });
    w.add(frame(4_000, { face: false, openness: null, irisH: null, irisV: null, head: null }));
    w.add(frame(4_500, { face: false, openness: null, irisH: null, irisV: null, head: null }));
    const p = w.take(5_000);
    expect(SignalFacePayload.parse(p)).toEqual(p);
    expect(p).toMatchObject({
      windowStartMono: 0,
      windowMs: 5_000,
      frames: 10,
      faceShare: 0.8,
      blinks: 1,
      irisH: 0.5,
      gazeSpread: 0.1,
      headYaw: 3.5,
      headRoll: 2,
      // Yaw changed by 1 degree between each of 8 frames: 7 degrees in 5 s.
      headMovement: 1.4,
      fps: 2,
      inferenceMs: 10,
      brightness: 0.5,
    });
    expect(p.eyeOpenness).toBeCloseTo(0.2625, 4);
    expect(p.blendshapes).toBeUndefined();
  });

  it('leaves out what it could not measure, and starts the next window at the end', () => {
    const w = new FaceWindow(1_000);
    w.add(frame(2_000, { face: false, openness: null, irisH: null, irisV: null, head: null }));
    w.add(frame(6_500));
    const first = w.take(6_000);
    expect(SignalFacePayload.parse(first)).toEqual(first);
    expect(first).toMatchObject({ windowStartMono: 1_000, frames: 1, faceShare: 0, blinks: 0 });
    for (const key of ['eyeOpenness', 'irisH', 'gazeSpread', 'headYaw', 'headMovement']) {
      expect(first).not.toHaveProperty(key);
    }
    // The frame at 6.5 s belongs to the next window.
    expect(w.take(11_000)).toMatchObject({ windowStartMono: 6_000, frames: 1, faceShare: 1 });
    // A window without frames (the camera stalled) still says so.
    expect(w.take(16_000)).toMatchObject({ frames: 0, faceShare: 0, fps: 0 });
  });

  it('counts a blink across a window boundary once', () => {
    const w = new FaceWindow(0);
    w.add(frame(4_900, { openness: 0.02 }));
    expect(w.take(5_000).blinks).toBe(1);
    w.add(frame(5_100, { openness: 0.03 }));
    w.add(frame(5_300, { openness: 0.3 }));
    expect(w.take(10_000).blinks).toBe(0);
  });

  it('averages facial-expression scores only when there are any', () => {
    const w = new FaceWindow(0);
    w.add(frame(100, { blendshapes: { mouthSmileLeft: 0.2, browDownLeft: 0 } }));
    w.add(frame(200, { blendshapes: { mouthSmileLeft: 0.4, browDownLeft: 0.1 } }));
    const p = w.take(5_000);
    expect(SignalFacePayload.parse(p)).toEqual(p);
    expect(p.blendshapes).toEqual({ mouthSmileLeft: 0.3, browDownLeft: 0.05 });
  });
});

describe('MouseWindow', () => {
  it('measures travel, speed, clicks, idle time and areas', () => {
    const w = new MouseWindow(0);
    // In the editor from 0 to 2 s, moving 100 px every 100 ms for the first second.
    for (let i = 0; i <= 10; i++) w.move(i * 100, i * 100, 0, 'editor');
    w.press(1_500, 'editor');
    // Then to the output at 2 s (a jump after a pause: travel, but no speed), and off the page at 4 s.
    w.move(2_000, 1_000, 300, 'output');
    w.leave(4_000);
    const p = w.take(5_000);
    expect(SignalMousePayload.parse(p)).toEqual(p);
    expect(p).toMatchObject({
      windowStartMono: 0,
      windowMs: 5_000,
      travelPx: 1_300,
      speed: 1_000,
      clicks: 1,
      areas: { task: 0, editor: 0.4, output: 0.4 },
    });
    // Movement in the slices from 0, 0.5, 1 and 2 s: 4 of 10.
    expect(p.idleShare).toBe(0.6);
  });

  it('keeps the area the pointer rests in for the next window', () => {
    const w = new MouseWindow(0);
    w.move(4_000, 10, 10, 'task');
    expect(w.take(5_000).areas.task).toBe(0.2);
    const still = w.take(10_000);
    expect(SignalMousePayload.parse(still)).toEqual(still);
    expect(still).toMatchObject({
      windowStartMono: 5_000,
      travelPx: 0,
      speed: 0,
      clicks: 0,
      idleShare: 1,
      areas: { task: 1, editor: 0, output: 0 },
    });
  });
});
