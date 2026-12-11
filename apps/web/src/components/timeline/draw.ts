/** Turns parts of a session into SVG paths, and times into words. Adapted from the study kit. */

/** The drawing is this wide and high, and stretched to the size on the screen. */
export const WIDTH = 1000;
export const HEIGHT = 100;

const STEPS = [
  ...[1, 2, 5, 10, 20, 50, 100, 200, 500],
  ...[1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600].map((s) => s * 1000),
];

/** The smallest round number of milliseconds that is at least this long. */
export const roundStep = (ms: number): number =>
  STEPS.find((s) => s >= ms) ?? Math.ceil(ms / 36e5) * 36e5;

/** How long one bar lasts when this much of the session is visible. */
export const barStep = (spanMs: number): number => roundStep(spanMs / 120);

const xOf = (t: number, start: number, end: number): number =>
  ((t - start) / (end - start)) * WIDTH;

/** One bar per `step`, as high as the number of times in it. */
export function barPath(times: Float64Array, start: number, end: number, step: number): string {
  // The highest bar of the whole session, so that heights stay the same while scrolling.
  const counts = new Map<number, number>();
  let highest = 1;
  for (const t of times) {
    const bar = Math.floor(t / step);
    const count = (counts.get(bar) ?? 0) + 1;
    counts.set(bar, count);
    if (count > highest) highest = count;
  }
  const width = (step / (end - start)) * WIDTH;
  let path = '';
  for (let bar = Math.floor(start / step); bar * step < end; bar++) {
    const count = counts.get(bar);
    if (!count) continue;
    const left = xOf(bar * step, start, end) + width * 0.15;
    path += `M${left.toFixed(1)} ${String(HEIGHT)}V${(HEIGHT * (1 - count / highest)).toFixed(1)}h${(width * 0.7).toFixed(1)}V${String(HEIGHT)}Z`;
  }
  return path;
}

/** Session time like 1:02, or 1:02.5 when less of the session is visible. */
export function clock(ms: number, spanMs = Infinity): string {
  const digits = spanMs < 2000 ? 3 : spanMs < 20_000 ? 1 : 0;
  const unit = 10 ** (3 - digits);
  const s = (Math.floor(ms / unit + 1e-6) * unit) / 1000;
  const minutes = Math.floor(s / 60);
  const seconds = (s % 60).toFixed(digits).padStart(digits ? digits + 3 : 2, '0');
  return minutes < 60
    ? `${String(minutes)}:${seconds}`
    : `${String(Math.floor(minutes / 60))}:${String(minutes % 60).padStart(2, '0')}:${seconds}`;
}

/** A length of time, like 3 min 12 s. */
export function duration(ms: number): string {
  if (ms < 1000) return `${String(Math.round(ms))} ms`;
  const s = Math.round(ms / 1000);
  const parts = [
    [Math.floor(s / 3600), 'h'],
    [Math.floor(s / 60) % 60, 'min'],
    [s % 60, 's'],
  ] as const;
  return parts.flatMap(([n, unit]) => (n ? [`${String(n)} ${unit}`] : [])).join(' ');
}
