/**
 * Mouse signals: pointer movement and presses on the page, on the session clock, summarised every
 * 5 s into `signal.mouse` events. Areas come from `data-signal-area` attributes on the task text,
 * the editor and the output. Only positions, times and the area are read: never keys, text or
 * what is under the pointer.
 */
import { SIGNAL_WINDOW_MS } from '@tunnelma/shared';

import type { SignalSink } from './sink';
import { MIN_LAST_WINDOW_MS } from './sink';
import type { PointerArea } from './windows';
import { MouseWindow } from './windows';

/** The screen area an element belongs to, from the nearest `data-signal-area`. */
export function areaOf(target: EventTarget | null): PointerArea {
  if (!target || !('closest' in target)) return null;
  const area = (target as Element).closest('[data-signal-area]')?.getAttribute('data-signal-area');
  return area === 'task' || area === 'editor' || area === 'output' ? area : null;
}

/** Where the pointer listeners go: the page's document. */
export type PointerRoot = Pick<Document, 'addEventListener' | 'removeEventListener'>;

/** Starts recording; the returned function stops it and sends the last window. */
export function startMouse(sink: SignalSink, root: PointerRoot = document): () => void {
  const summary = new MouseWindow(sink.now());
  const options = { capture: true, passive: true } as const;
  const onMove = (e: PointerEvent): void => {
    summary.move(sink.now(), e.clientX, e.clientY, areaOf(e.target));
  };
  const onDown = (e: PointerEvent): void => {
    summary.press(sink.now(), areaOf(e.target));
  };
  // Leaving the page: pointerout with nothing on the page to go to.
  const onOut = (e: PointerEvent): void => {
    if (e.relatedTarget === null) summary.leave(sink.now());
  };
  root.addEventListener('pointermove', onMove, options);
  root.addEventListener('pointerdown', onDown, options);
  root.addEventListener('pointerout', onOut, options);
  let start = sink.now();
  const timer = setInterval(() => {
    start = sink.now();
    sink.log('signal.mouse', summary.take(start));
  }, SIGNAL_WINDOW_MS);

  return () => {
    clearInterval(timer);
    root.removeEventListener('pointermove', onMove, options);
    root.removeEventListener('pointerdown', onDown, options);
    root.removeEventListener('pointerout', onOut, options);
    const end = sink.now();
    if (end - start >= MIN_LAST_WINDOW_MS) sink.log('signal.mouse', summary.take(end));
  };
}
