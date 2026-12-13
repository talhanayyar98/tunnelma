/** Personal codes made in advance, as a file to hand out. */
import type { CreateParticipantsResponse } from '@tunnelma/shared';

type Made = CreateParticipantsResponse['participants'][number];

const cell = (value: string): string =>
  /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;

/**
 * One row per code: what the researcher hands out, and what the study shows for it. `team` is
 * empty for codes made without a team.
 */
export function codesCsv(rows: Made[], conditionName: (id: string | null) => string): string {
  const lines = [
    'participant,personal_code,condition,team,test',
    ...rows.map((row) =>
      [
        row.code,
        row.personalCode,
        conditionName(row.conditionId),
        row.team === null ? '' : String(row.team),
        row.isTest ? 'yes' : 'no',
      ]
        .map(cell)
        .join(','),
    ),
  ];
  return `${lines.join('\r\n')}\r\n`;
}
