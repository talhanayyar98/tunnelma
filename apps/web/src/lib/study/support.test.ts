import { DEFAULT_SUPPORT, SupportConfig } from '@tunnelma/shared';
import { describe, expect, it } from 'vitest';

import { defaultRule, ruleOf, templatesOf, withRule } from './support';

describe('support settings', () => {
  it('switch rules off and on again, in a fixed order', () => {
    const off = withRule(DEFAULT_SUPPORT, 'failed_runs', null);
    expect(ruleOf(off, 'failed_runs')).toBeUndefined();
    const on = withRule(off, 'failed_runs', defaultRule('failed_runs', []));
    expect(on.rules.map((r) => r.kind)).toEqual(DEFAULT_SUPPORT.rules.map((r) => r.kind));
    expect(SupportConfig.safeParse(on).success).toBe(true);
  });

  it('start check-in rules with options the study has', () => {
    expect(defaultRule('checkin_answer', ['bored', 'confused']).itemIds).toEqual(['confused']);
    expect(defaultRule('checkin_answer', ['calm', 'tired']).itemIds).toEqual(['calm']);
  });

  it('read general hints one per line', () => {
    expect(templatesOf('  Read the error message.\n\nTry a smaller example.  \n')).toEqual([
      'Read the error message.',
      'Try a smaller example.',
    ]);
  });
});
