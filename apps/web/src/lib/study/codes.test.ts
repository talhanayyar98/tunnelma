import { describe, expect, it } from 'vitest';

import { codesCsv } from './codes';

describe('codesCsv', () => {
  it('lists each code with its team, quoting names that need it', () => {
    const csv = codesCsv(
      [
        {
          id: 'a',
          code: 'P001',
          personalCode: 'K7MP-4QXT',
          conditionId: 'c1',
          isTest: false,
          team: 3,
        },
        {
          id: 'b',
          code: 'T001',
          personalCode: 'ABCD-EFGH',
          conditionId: null,
          isTest: true,
          team: null,
        },
      ],
      (id) => (id === 'c1' ? 'Hints, "short"' : 'assigned at first join'),
    );
    expect(csv).toBe(
      'participant,personal_code,condition,team,test\r\n' +
        'P001,K7MP-4QXT,"Hints, ""short""",3,no\r\n' +
        'T001,ABCD-EFGH,assigned at first join,,yes\r\n',
    );
  });
});
