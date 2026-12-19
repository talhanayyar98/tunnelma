import type { ProgressResponse } from '@tunnelma/shared';
import { describe, expect, it } from 'vitest';

import { nextSession } from './finished';

const progress = (states: ProgressResponse['sessions'][number]['state'][]): ProgressResponse => ({
  study: {
    id: '01938f7e-8c1a-7b3e-9f2a-1c2d3e4f5a6b',
    title: 'S',
    mode: 'course',
    language: 'en',
    status: 'active',
  },
  participantCode: 'P001',
  isTest: false,
  sessions: states.map((state, i) => ({
    index: i + 1,
    title: `Week ${String(i + 1)}`,
    tasks: 3,
    state,
    opensAt: state === 'waiting' ? '2026-12-18T08:00:00.000Z' : null,
  })),
  pending: null,
});

describe('nextSession', () => {
  it('is the one that can start or is waiting to open', () => {
    expect(nextSession(progress(['done', 'waiting', 'later']))).toEqual({
      index: 2,
      title: 'Week 2',
      opensAt: '2026-12-18T08:00:00.000Z',
    });
    expect(nextSession(progress(['done', 'open']))).toMatchObject({ index: 2, opensAt: null });
  });

  it('is empty when every session is done', () => {
    expect(nextSession(progress(['done', 'done']))).toBeNull();
  });
});
