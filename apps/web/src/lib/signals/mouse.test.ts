import { SIGNAL_WINDOW_MS } from '@tunnelma/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PointerRoot } from './mouse';
import { areaOf, startMouse } from './mouse';
import type { SignalSink, SignalType } from './sink';

/** An element inside the given area. */
const inside = (area: string | null) =>
  ({
    closest: () => (area === null ? null : { getAttribute: () => area }),
  }) as unknown as Element;

describe('areaOf', () => {
  it('reads the nearest data-signal-area, and nothing else', () => {
    expect(areaOf(inside('editor'))).toBe('editor');
    expect(areaOf(inside('task'))).toBe('task');
    expect(areaOf(inside('sidebar'))).toBeNull();
    expect(areaOf(inside(null))).toBeNull();
    expect(areaOf(null)).toBeNull();
    expect(areaOf({} as EventTarget)).toBeNull();
  });
});

describe('startMouse', () => {
  let t = 0;
  const logged: { type: SignalType; payload: unknown }[] = [];
  const sink: SignalSink = {
    now: () => t,
    log: (type, payload) => logged.push({ type, payload }),
  };
  const listeners = new Map<string, (e: unknown) => void>();
  const root = {
    addEventListener: (type: string, listener: (e: unknown) => void) => {
      listeners.set(type, listener);
    },
    removeEventListener: (type: string) => {
      listeners.delete(type);
    },
  } as unknown as PointerRoot;
  const fire = (type: string, at: number, event: object) => {
    t = at;
    listeners.get(type)?.(event);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    t = 1_000;
    logged.length = 0;
    listeners.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends one window every 5 s on the session clock, and the last one when stopped', () => {
    const stop = startMouse(sink, root);
    fire('pointermove', 1_100, { clientX: 0, clientY: 0, target: inside('editor') });
    fire('pointermove', 1_200, { clientX: 30, clientY: 40, target: inside('editor') });
    fire('pointerdown', 1_300, { target: inside('editor') });
    fire('pointerout', 3_600, { relatedTarget: null });
    t = 1_000 + SIGNAL_WINDOW_MS;
    vi.advanceTimersByTime(SIGNAL_WINDOW_MS);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toEqual({
      type: 'signal.mouse',
      payload: expect.objectContaining({
        windowStartMono: 1_000,
        windowMs: SIGNAL_WINDOW_MS,
        travelPx: 50,
        clicks: 1,
        // Over the editor from 1.1 s until the pointer left at 3.6 s: half the window.
        areas: { task: 0, editor: 0.5, output: 0 },
      }) as unknown,
    });

    t = 8_000;
    stop();
    expect(logged).toHaveLength(2);
    expect(logged[1]?.payload).toMatchObject({ windowStartMono: 6_000, windowMs: 2_000 });
    expect(listeners.size).toBe(0);
  });

  it('does not send a last window shorter than a second', () => {
    const stop = startMouse(sink, root);
    t = 1_500;
    stop();
    expect(logged).toEqual([]);
  });
});
