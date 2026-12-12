import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { installStorage } from '../test/storage';
import { loadParticipant, saveParticipant, studyPath } from './participant';

const studyId = '01938f7e-8c1a-7b3e-9f2a-1c2d3e4f5a6b';
const joined = {
  studyId,
  participantId: '01938f7e-8c1a-7b3e-9f2a-1c2d3e4f5a6c',
  code: 'P001',
  token: 't'.repeat(43),
};

beforeEach(() => {
  installStorage();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the participant stored in this browser', () => {
  it('belongs to its study whether the link names it by slug or by id', () => {
    saveParticipant({ ...joined, studySlug: 'intro-python' });
    expect(loadParticipant('intro-python')?.code).toBe('P001');
    expect(loadParticipant(studyId)?.code).toBe('P001');
    expect(loadParticipant('another-study')).toBeNull();
    expect(studyPath({ studyId, studySlug: 'intro-python' })).toBe('/study/intro-python');
  });

  it('keeps working for someone who joined before studies had slugs', () => {
    saveParticipant(joined);
    const stored = loadParticipant(studyId);
    expect(stored).toMatchObject({ studySlug: null, personalCode: null });
    expect(stored && studyPath(stored)).toBe(`/study/${studyId}`);
  });
});
