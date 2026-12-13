import { describe, expect, it } from 'vitest';

import type { PromptView } from './groups';
import {
  CollaborationConfig,
  DEFAULT_COLLABORATION,
  scriptPromptText,
  scriptReason,
} from './groups';

const VIOLET = 'p-violet';
const AMBER = 'p-amber';
const TEAL = 'p-teal';

const pair = [
  { participantId: VIOLET, label: 'Violet' },
  { participantId: AMBER, label: 'Amber' },
] as const;

function view(patch: Partial<PromptView>): PromptView {
  return { you: VIOLET, members: pair, driverId: AMBER, ...patch };
}

describe('CollaborationConfig', () => {
  it('accepts the defaults', () => {
    expect(CollaborationConfig.parse(DEFAULT_COLLABORATION)).toEqual(DEFAULT_COLLABORATION);
  });
});

describe('scriptPromptText', () => {
  it('tells each member of a pair their own role', () => {
    expect(scriptPromptText('role_swap', view({}))).toBe(
      'Swap roles: Amber types (driver), you guide (navigator).',
    );
    expect(scriptPromptText('role_swap', view({ you: AMBER }))).toBe(
      'Swap roles: You type (driver), Violet guides (navigator).',
    );
    expect(scriptPromptText('role_swap', view({ first: true }))).toMatch(/^Roles: /);
  });

  it('names every navigator in a larger group, the reader first', () => {
    const three = [...pair, { participantId: TEAL, label: 'Teal' }] as const;
    expect(scriptPromptText('role_swap', view({ you: TEAL, members: three }))).toBe(
      'Swap roles: Amber types (driver), you and Violet guide (navigators).',
    );
    expect(scriptPromptText('role_swap', view({ members: three, driverId: VIOLET }))).toBe(
      'Swap roles: You type (driver), Amber and Teal guide (navigators).',
    );
  });

  it('has fixed texts for the other scripts', () => {
    expect(scriptPromptText('explain_before_run', view({}))).toContain('what you expect');
    expect(scriptPromptText('turn_taking', view({}))).toContain('switching who types');
  });
});

describe('scriptReason', () => {
  it('says why, with the condition’s numbers', () => {
    expect(scriptReason('role_swap', DEFAULT_COLLABORATION)).toBe('Roles swap every 5 min');
    expect(scriptReason('turn_taking', DEFAULT_COLLABORATION, { share: 0.914 })).toBe(
      'One member typed 91% of the code in the last 5 min',
    );
  });
});
