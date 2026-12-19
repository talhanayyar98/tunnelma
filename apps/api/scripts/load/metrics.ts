/** What the load test measures: latency and errors per route, and a few counters. */

export interface Summary {
  count: number;
  errors: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
}

/** The value below which `q` (0–1) of the sorted values lie, by the nearest-rank method. */
export function percentile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return 0;
  const rank = Math.max(1, Math.ceil(q * sorted.length));
  return sorted[Math.min(rank, sorted.length) - 1] ?? 0;
}

export function summarize(values: readonly number[], errors = 0): Summary {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    count: sorted.length,
    errors,
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    p99: percentile(sorted, 0.99),
    max: sorted.at(-1) ?? 0,
  };
}

export class Metrics {
  readonly #latency = new Map<string, number[]>();
  readonly #errors = new Map<string, Map<string, number>>();
  readonly #counters = new Map<string, number>();

  /** A finished request, or live round trip, and how long it took in ms. */
  time(route: string, ms: number): void {
    const list = this.#latency.get(route) ?? [];
    list.push(ms);
    this.#latency.set(route, list);
  }

  /** A failed request: `kind` is the status code or the network error. */
  error(route: string, kind: string): void {
    const kinds = this.#errors.get(route) ?? new Map<string, number>();
    kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
    this.#errors.set(route, kinds);
  }

  count(name: string, by = 1): void {
    this.#counters.set(name, (this.#counters.get(name) ?? 0) + by);
  }

  counter(name: string): number {
    return this.#counters.get(name) ?? 0;
  }

  routes(): { route: string; summary: Summary; errors: Record<string, number> }[] {
    const names = new Set([...this.#latency.keys(), ...this.#errors.keys()]);
    return [...names].sort().map((route) => {
      const kinds = this.#errors.get(route) ?? new Map<string, number>();
      const errors = Object.fromEntries(kinds);
      const total = [...kinds.values()].reduce((sum, n) => sum + n, 0);
      return { route, summary: summarize(this.#latency.get(route) ?? [], total), errors };
    });
  }

  counters(): Record<string, number> {
    return Object.fromEntries([...this.#counters].sort(([a], [b]) => a.localeCompare(b)));
  }
}
