import { AuditAction } from '@tunnelma/shared';
import { describe, expect, it } from 'vitest';

import { ACTION_LABEL, actorName } from './audit';

describe('the activity log in words', () => {
  it('has a label for every action', () => {
    for (const action of AuditAction.options) expect(ACTION_LABEL[action]).toMatch(/^[A-Z]/);
  });

  it('names who acted', () => {
    const actor = { id: '01938f7e-8c1a-7b3e-9f2a-1c2d3e4f5a6b', name: 'Ada', email: 'a@x.org' };
    expect(actorName({ actor, action: 'study.open', details: null })).toBe('Ada');
    expect(actorName({ actor: null, action: 'participant.withdraw', details: null })).toBe(
      'The participant',
    );
    expect(actorName({ actor: null, action: 'study.data_deleted', details: null })).toBe('System');
  });
});
