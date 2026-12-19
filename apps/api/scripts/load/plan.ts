/**
 * The class, worked out before it starts: who arrives when, and the sessions each student plays,
 * from the seed script's simulator (with Python run for real, so runs fail and pass as they
 * would). Each student gets sessions enough to keep working until the class ends. A few solo
 * students reload the page, lose the network or close the tab in their first, as in a real class.
 */
import type { CheckinConfig } from '@tunnelma/shared';
import type { TaskSource } from '@tunnelma/tasks';

import { Random } from '../seed/random';
import type { Persona, Profile, RunPython, SimResult } from '../seed/simulate';
import { simulate } from '../seed/simulate';
import type { StudentPlan } from './student';

export interface ClassOptions {
  solo: number;
  pairs: number;
  /** Students arrive at random over this many ms. */
  arrivalMs: number;
  /** How long the class lasts, in ms. */
  classMs: number;
  /** The most sessions a student can work through: the studies' schedule. */
  sessions: number;
  tasks: TaskSource[];
  /** Join code and check-in settings of each study. */
  soloStudy: { joinCode: string; checkins: CheckinConfig } | null;
  pairStudy: { joinCode: string; checkins: CheckinConfig } | null;
  run: RunPython;
  seed: number;
}

const PROFILES: Record<Profile, number> = { fluent: 0.3, steady: 0.45, struggling: 0.25 };

/** Mishaps of solo student `i`: one in ten reloads, one in fifteen goes offline, one in twenty closes the tab. */
export function mishaps(i: number, tasks: number): Partial<Persona> {
  return {
    ...(i % 10 === 3 && { reloadAt: Math.min(1, tasks - 1) }),
    ...(i % 15 === 7 && { offlineAt: Math.min(2, tasks - 1) }),
    ...(i % 20 === 11 && { closeAt: Math.min(3, tasks - 1) }),
  };
}

export function planClass(options: ClassOptions): StudentPlan[] {
  const plans: StudentPlan[] = [];
  const random = new Random(options.seed);
  const startMs = Date.now();
  const add = (
    name: string,
    kind: 'solo' | 'pair',
    study: { joinCode: string; checkins: CheckinConfig },
    special: Partial<Persona>,
    index: number,
  ): void => {
    const profile = random.weighted(PROFILES);
    const arriveMs = Math.round(random.between(0, options.arrivalMs));
    // A pair works at the pace of the member who types, so members get sessions to spare.
    const needMs = (options.classMs - arriveMs) * (kind === 'pair' ? 2 : 1);
    const sims: SimResult[] = [];
    let plannedMs = 0;
    while (sims.length < options.sessions && plannedMs < needMs) {
      const sim = simulate({
        persona: { profile, ...(sims.length === 0 && special) },
        tasks: options.tasks,
        checkins: study.checkins,
        random: new Random(options.seed + 7_919 * (index + 1) + 104_729 * sims.length),
        run: options.run,
        startMs,
        sessionIndex: sims.length + 1,
      });
      sims.push(sim);
      if (sim.ending === 'timeout') break;
      plannedMs += (sim.events.at(-1)?.at ?? 0) + 20_000;
    }
    plans.push({ name, kind, joinCode: study.joinCode, arriveMs, sims });
  };
  const pad = (n: number): string => String(n + 1).padStart(3, '0');
  if (options.soloStudy) {
    for (let i = 0; i < options.solo; i += 1) {
      add(`S${pad(i)}`, 'solo', options.soloStudy, mishaps(i, options.tasks.length), i);
    }
  }
  if (options.pairStudy) {
    for (let i = 0; i < options.pairs * 2; i += 1) {
      add(`P${pad(i)}`, 'pair', options.pairStudy, {}, options.solo + i);
    }
  }
  return plans.sort((a, b) => a.arriveMs - b.arriveMs);
}

/** How long the planned sessions are, in minutes: their median and range. */
export function sessionMinutes(plans: StudentPlan[]): { median: number; min: number; max: number } {
  const minutes = plans
    .flatMap((p) => p.sims.map((sim) => (sim.events.at(-1)?.at ?? 0) / 60_000))
    .sort((a, b) => a - b);
  return {
    median: minutes[Math.floor(minutes.length / 2)] ?? 0,
    min: minutes[0] ?? 0,
    max: minutes.at(-1) ?? 0,
  };
}
