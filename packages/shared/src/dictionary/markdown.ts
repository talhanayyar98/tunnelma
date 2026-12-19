import type { Column } from './columns';
import { columnsOf } from './columns';
import { EVENT_SCHEMAS, SCHEMA_VERSION } from '../events';
import { envelopeColumns, eventFileName, EXPORT_TABLES, payloadColumns } from '../export-files';

/** The whole data dictionary as Markdown. `pnpm dictionary` writes it to docs/DATA_DICTIONARY.md. */
export function renderDataDictionary(): string {
  const out: string[] = [];
  out.push(
    '# Data dictionary',
    '',
    '<!-- Generated from the Zod schemas in packages/shared by `pnpm dictionary`. Do not edit by hand. -->',
    '',
    `Event schema version: **${SCHEMA_VERSION}**. Every study export contains a copy of this file.`,
    '',
    'Each event carries the version it was recorded under (`schemaVersion`), so a study that ran across an upgrade can be read event by event. A new minor version only adds event types or optional fields: analyses written for an earlier one keep working. A new major version removes, renames or changes types or fields, and Tunnelma’s changelog says how to read older data.',
    '',
    '## Conventions',
    '',
    '- An empty cell means the value is missing or does not apply.',
    '- Times are ISO 8601 in UTC, such as `2026-12-11T10:00:00.000Z`. Durations and offsets are in milliseconds.',
    '- Ids are UUIDv7: they sort by creation time. Participants appear only under pseudonymous ids and codes.',
    '- Cells of type "list" hold JSON; the fields of each element are listed below the table.',
    '- Booleans are written as `true` and `false`.',
    '- Text, including code, is exported exactly as recorded. Spreadsheet programs may treat cells starting with `=` as formulas; import the files instead of opening them directly.',
    '- Rows with `synthetic` = true are demo data made by the seed script. Leave them, and participants with `isTest` = true, out of analyses.',
    '',
    '## Files in an export',
    '',
    '| File | Contents |',
    '| --- | --- |',
    '| `events.jsonl` | Every event, one JSON object per line, with the payload nested under `payload`. |',
    '| `events_<type>.csv` | One file per event type: the envelope columns, then the payload columns. |',
  );
  for (const table of EXPORT_TABLES) out.push(`| \`${table.file}\` | ${table.description} |`);
  out.push(
    '| `tasks/<id>@<version>.yaml` | The exact content of each task version in `task_versions.csv`, in the task file format, without the reference solution. |',
    '| `study.json` | The study settings: mode, the language participants see, consent texts, check-in settings, generated-hint settings and task list. |',
    '| `prompts/<version>.md` | The system prompts of the hint prompt version the study used, with their SHA-256 (studies with generated hints). |',
    '| `DATA_DICTIONARY.md` | This file. |',
    '| `README.txt` | When and by whom the export was made, and the schema version. |',
    '',
    '## Event envelope',
    '',
    'The first columns of every event file.',
    '',
  );
  out.push(...table(envelopeColumns()));

  out.push('## Event types', '');
  for (const schema of EVENT_SCHEMAS) {
    const type = schema.shape.type.value;
    out.push(
      `### \`${type}\``,
      '',
      `${schema.description ?? ''} File: \`${eventFileName(type)}\`.`,
      '',
    );
    out.push(...table(payloadColumns(type)));
  }

  out.push('## Tables', '');
  for (const exportTable of EXPORT_TABLES) {
    out.push(`### \`${exportTable.file}\``, '', exportTable.description, '');
    out.push(...table(columnsOf(exportTable.schema)));
  }
  return out.join('\n') + '\n';
}

function table(columns: Column[]): string[] {
  const lines = [
    '| Column | Type | Unit | Required | Description |',
    '| --- | --- | --- | --- | --- |',
  ];
  const lists: Column[] = [];
  for (const column of columns) {
    lines.push(row(column));
    if (column.items) lists.push(column);
  }
  for (const list of lists) {
    lines.push('', `Each element of \`${list.name}\`:`, '');
    lines.push(
      '| Field | Type | Unit | Required | Description |',
      '| --- | --- | --- | --- | --- |',
    );
    for (const item of list.items ?? []) lines.push(row(item));
  }
  lines.push('');
  return lines;
}

function row(column: Column): string {
  const values = column.values
    ? ` Values: ${column.values.map((v) => `\`${v}\``).join(', ')}.`
    : '';
  const description = (column.description + values).replaceAll('|', '\\|').trim();
  return `| \`${column.name}\` | ${column.type} | ${column.unit ?? ''} | ${column.required ? 'yes' : 'no'} | ${description} |`;
}
