/** Letters for an avatar: the first letters of the first and last word, or of the only word. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0];
  if (first === undefined) return '?';
  const last = words.length > 1 ? words.at(-1) : undefined;
  // Array.from splits by code point, so a letter outside the BMP is not cut in half.
  const letters = (Array.from(first)[0] ?? '') + (last ? (Array.from(last)[0] ?? '') : '');
  return letters.toUpperCase();
}
