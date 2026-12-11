/**
 * A second line of defence for "no raw video ever leaves the browser": refuses anything in an
 * event that is not plain JSON data, such as binary buffers, images, video frames or data URLs.
 * The Zod schemas already limit every field; this catches what a schema change could let in.
 * Adapted from the study kit's guardRow.
 */
const MAX_DEPTH = 8;
/** data:image/png;base64,… and similar; plain text such as `data: int = 5` is fine. */
const DATA_URL = /^\s*data:[a-z]+\/[a-z0-9.+-]+[;,]/i;

/** Null if the value is plain JSON data, otherwise the reason it is not. */
export function checkPlainData(value: unknown, depth = 0): string | null {
  if (depth > MAX_DEPTH) return `nested deeper than ${String(MAX_DEPTH)}`;
  if (value === null || value === undefined || typeof value === 'boolean') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? null : 'non-finite number';
  if (typeof value === 'string') return DATA_URL.test(value) ? 'data URLs are not allowed' : null;
  if (typeof value !== 'object') return `unsupported type ${typeof value}`;
  if (Array.isArray(value)) {
    for (const item of value as unknown[]) {
      const problem = checkPlainData(item, depth + 1);
      if (problem) return problem;
    }
    return null;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    // ArrayBuffer, typed arrays, Blob, ImageData, ImageBitmap, VideoFrame, Date, Map, DOM nodes…
    const name = (value as { constructor?: { name?: unknown } }).constructor?.name;
    return `unsupported object type ${typeof name === 'string' && name ? name : 'unknown'}`;
  }
  for (const item of Object.values(value)) {
    const problem = checkPlainData(item, depth + 1);
    if (problem) return problem;
  }
  return null;
}
