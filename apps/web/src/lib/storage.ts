/**
 * Small wrappers around Web Storage. Storage can be missing or throw (private modes, blocked
 * storage, a full quota); the app then still works, it just can't recover after a reload.
 */
type Area = 'local' | 'session';

function area(kind: Area): Storage | null {
  try {
    return kind === 'local' ? globalThis.localStorage : globalThis.sessionStorage;
  } catch {
    return null;
  }
}

export function readJson(kind: Area, key: string): unknown {
  try {
    const raw = area(kind)?.getItem(key);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

/** Returns false if the value could not be saved. */
export function writeJson(kind: Area, key: string, value: unknown): boolean {
  try {
    const store = area(kind);
    if (!store) return false;
    store.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function removeKey(kind: Area, key: string): void {
  try {
    area(kind)?.removeItem(key);
  } catch {
    // Storage blocked: nothing to remove.
  }
}

/** Removes every key that starts with the prefix. */
export function removePrefix(kind: Area, prefix: string): void {
  const store = area(kind);
  if (!store) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i);
      if (key?.startsWith(prefix)) keys.push(key);
    }
    for (const key of keys) store.removeItem(key);
  } catch {
    // Storage blocked.
  }
}
