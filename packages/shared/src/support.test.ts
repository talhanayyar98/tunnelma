import { describe, expect, it } from 'vitest';

import { ScheduleInput } from './schedule';
import { DEFAULT_SUPPORT, SupportConfig } from './support';
import { TaskSetInput } from './task-sets';

describe('SupportConfig', () => {
  it('accepts the defaults', () => {
    expect(SupportConfig.parse(DEFAULT_SUPPORT)).toEqual(DEFAULT_SUPPORT);
  });

  it('allows each kind of rule once', () => {
    const rules = [
      { kind: 'failed_runs', count: 3, windowSec: 120 },
      { kind: 'failed_runs', count: 5, windowSec: 300 },
    ];
    expect(SupportConfig.safeParse({ ...DEFAULT_SUPPORT, rules }).success).toBe(false);
  });
});

describe('TaskSetInput', () => {
  it('rejects a task listed twice', () => {
    expect(TaskSetInput.safeParse({ title: 'A', taskIds: ['py-a', 'py-a'] }).success).toBe(false);
    expect(TaskSetInput.parse({ title: 'A', taskIds: ['py-a'] }).description).toBe('');
  });
});

describe('ScheduleInput', () => {
  it('needs at least one session', () => {
    expect(ScheduleInput.safeParse([]).success).toBe(false);
    const session = { title: 'Week 1', taskSetId: null, opensAt: null, minGapHours: null };
    expect(ScheduleInput.safeParse([session]).success).toBe(true);
  });
});
