/**
 * The keys that switch what Tab does in the code editor: indent, or move the focus on. They are
 * Monaco's own for "Tab moves focus": Ctrl+M, or Ctrl+Shift+M on Apple systems, where Cmd+M
 * minimises the window.
 */
export function tabFocusKeys(userAgent: string): string {
  return /Macintosh|iPad|iPhone/.test(userAgent) ? 'Ctrl+Shift+M' : 'Ctrl+M';
}

/** The keys for this browser; Ctrl+M where there is none. */
export function browserTabFocusKeys(): string {
  return tabFocusKeys(typeof navigator === 'undefined' ? '' : navigator.userAgent);
}
