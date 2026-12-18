/**
 * Lab signals. The study page imports this module dynamically, and only when the session records a
 * signal: a lab study that enables it, for a participant who agreed to it. A course study never
 * loads it (the end-to-end tests check the network for this marker).
 */
import type { FaceSensor } from './face/sensor';
import { startMouse } from './mouse';
import type { SignalSink } from './sink';

/** Appears in this module's code, so tests can tell whether a browser loaded it. */
export const LAB_SIGNALS_MARKER = 'tunnelma-lab-signals';

export interface LabSignals {
  /** Stops every sensor and sends the last windows. */
  stop(): Promise<void>;
}

export function startSignals(
  sink: SignalSink,
  signals: { mouse: boolean; face: FaceSensor | null },
): LabSignals {
  const stopMouse = signals.mouse ? startMouse(sink) : null;
  signals.face?.record(sink);
  let stopping: Promise<void> | null = null;
  return {
    stop() {
      stopping ??= (async () => {
        stopMouse?.();
        const blocked = (await signals.face?.stop()) ?? [];
        if (blocked.length > 0) {
          console.info(
            `[${LAB_SIGNALS_MARKER}] the face worker refused ${String(blocked.length)} request(s): ${[...new Set(blocked)].join(', ')}`,
          );
        }
      })();
      return stopping;
    },
  };
}
