/**
 * Holds a lock while this tab records a participant's session, so the same session is never
 * recorded by two tabs at once (their clocks and drafts would disagree). Uses the Web Locks API;
 * browsers without it go without the check. Resolves to a release function, or null if another
 * tab holds the lock.
 */
export function lockTab(name: string): Promise<(() => void) | null> {
  const locks = (navigator as { locks?: LockManager }).locks;
  if (!locks) return Promise.resolve(() => undefined);
  return new Promise((resolve, reject) => {
    locks
      .request(name, { ifAvailable: true }, (lock) => {
        if (!lock) {
          resolve(null);
          return undefined;
        }
        // The lock is held until this promise settles.
        return new Promise<void>((release) => {
          resolve(release);
        });
      })
      .catch(reject);
  });
}
