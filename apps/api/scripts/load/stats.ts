/**
 * CPU and memory of the stack's containers during the test, from `docker stats` every 10 s, and
 * of this script itself, so a busy load generator does not pass for a slow server.
 */
import { execFile } from 'node:child_process';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** A size as `docker stats` writes it, such as 512KiB, 123.4MiB or 1.2GiB, in MiB. */
export function parseSize(text: string): number {
  const match = /^([\d.]+)\s*([KMGT]?i?B)$/i.exec(text.trim());
  if (!match) return Number.NaN;
  const value = Number(match[1]);
  const unit = (match[2] ?? 'B').toUpperCase();
  const factor: Record<string, number> = {
    B: 1 / 1_048_576,
    KB: 1_000 / 1_048_576,
    KIB: 1 / 1_024,
    MB: 1_000_000 / 1_048_576,
    MIB: 1,
    GB: 1_000_000_000 / 1_048_576,
    GIB: 1_024,
    TB: 1e12 / 1_048_576,
    TIB: 1_048_576,
  };
  return value * (factor[unit] ?? Number.NaN);
}

export interface ContainerSummary {
  name: string;
  samples: number;
  cpuAvg: number;
  cpuMax: number;
  memAvgMiB: number;
  memMaxMiB: number;
}

export class DockerStats {
  readonly #match: string;
  readonly #samples = new Map<string, { cpu: number[]; mem: number[] }>();
  #timer: ReturnType<typeof setInterval> | undefined;
  #busy = false;
  problem: string | null = null;

  /** Samples the containers whose names contain `match`. */
  constructor(match: string) {
    this.#match = match;
  }

  start(everyMs = 10_000): void {
    void this.#sample();
    this.#timer = setInterval(() => void this.#sample(), everyMs);
  }

  stop(): void {
    clearInterval(this.#timer);
  }

  summary(): ContainerSummary[] {
    const avg = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
    return [...this.#samples]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, { cpu, mem }]) => ({
        name,
        samples: cpu.length,
        cpuAvg: avg(cpu),
        cpuMax: Math.max(0, ...cpu),
        memAvgMiB: avg(mem),
        memMaxMiB: Math.max(0, ...mem),
      }));
  }

  async #sample(): Promise<void> {
    if (this.#busy) return;
    this.#busy = true;
    try {
      const { stdout } = await run('docker', ['stats', '--no-stream', '--format', '{{json .}}']);
      for (const line of stdout.split('\n')) {
        if (!line.trim()) continue;
        const row = JSON.parse(line) as { Name: string; CPUPerc: string; MemUsage: string };
        if (!row.Name.includes(this.#match)) continue;
        const entry = this.#samples.get(row.Name) ?? { cpu: [], mem: [] };
        entry.cpu.push(Number.parseFloat(row.CPUPerc));
        entry.mem.push(parseSize(row.MemUsage.split('/')[0] ?? ''));
        this.#samples.set(row.Name, entry);
      }
    } catch (error) {
      this.problem = error instanceof Error ? error.message : String(error);
    } finally {
      this.#busy = false;
    }
  }
}

/** This process: average CPU (100 = one core) and how late its timers ran. */
export class SelfStats {
  readonly #cpu = process.cpuUsage();
  readonly #since = performance.now();
  readonly #lag = monitorEventLoopDelay({ resolution: 20 });

  constructor() {
    this.#lag.enable();
  }

  summary(): { cpuAvg: number; lagP99Ms: number; lagMaxMs: number; rssMiB: number } {
    const used = process.cpuUsage(this.#cpu);
    const elapsedUs = (performance.now() - this.#since) * 1_000;
    return {
      cpuAvg: ((used.user + used.system) / elapsedUs) * 100,
      lagP99Ms: this.#lag.percentile(99) / 1e6,
      lagMaxMs: this.#lag.max / 1e6,
      rssMiB: process.memoryUsage().rss / 1_048_576,
    };
  }
}
