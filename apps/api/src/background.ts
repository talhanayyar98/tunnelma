/**
 * Work that goes on after a response, such as writing a generated hint. Failures are logged and
 * never crash the API; tests can wait until nothing is left running.
 */
export class Background {
  readonly #running = new Set<Promise<unknown>>();
  readonly #log: (message: string, error: unknown) => void;

  constructor(log: (message: string, error: unknown) => void = console.error) {
    this.#log = log;
  }

  /** Runs a task in the background under a name for the log. */
  run(name: string, task: () => Promise<unknown>): void {
    const promise = task().catch((error: unknown) => {
      this.#log(`[api] ${name} failed:`, error);
    });
    this.#running.add(promise);
    void promise.finally(() => this.#running.delete(promise));
  }

  /** Resolves once every task, including any they started, has finished. */
  async idle(): Promise<void> {
    while (this.#running.size > 0) await Promise.all([...this.#running]);
  }
}
