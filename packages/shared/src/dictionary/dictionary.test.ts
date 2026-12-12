import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { EVENT_TYPES } from '../events';
import {
  envelopeColumns,
  eventColumns,
  eventRow,
  EXPORT_TABLES,
  payloadColumns,
} from '../export-files';
import { sampleEvent } from '../testing';
import { columnsOf, rowOf } from './columns';
import { renderDataDictionary } from './markdown';

const Example = z.object({
  id: z.string().describe('Id.'),
  count: z.number().int().meta({ description: 'Count.', unit: 'ms' }),
  kind: z.enum(['a', 'b']).describe('Kind.'),
  note: z.string().optional().describe('Note.'),
  endedAt: z.iso.datetime().nullable().describe('End.'),
  client: z.object({ os: z.string().describe('OS.') }),
  items: z.array(z.object({ name: z.string().describe('Name.') })).describe('Items.'),
  tags: z.array(z.string()).describe('Tags.'),
});

describe('columnsOf', () => {
  const columns = columnsOf(Example);
  const byName = new Map(columns.map((c) => [c.name, c]));

  it('flattens nested objects into dotted names, in order', () => {
    expect(columns.map((c) => c.name)).toEqual([
      'id',
      'count',
      'kind',
      'note',
      'endedAt',
      'client.os',
      'items',
      'tags',
    ]);
  });

  it('keeps types, units, allowed values and descriptions', () => {
    expect(byName.get('count')).toMatchObject({ type: 'integer', unit: 'ms', required: true });
    expect(byName.get('kind')).toMatchObject({ type: 'text', values: ['a', 'b'] });
    expect(byName.get('endedAt')).toMatchObject({ type: 'datetime', description: 'End.' });
    expect(byName.get('tags')?.type).toBe('list of text (JSON)');
  });

  it('marks optional and nullable fields as not required', () => {
    expect(byName.get('note')?.required).toBe(false);
    expect(byName.get('endedAt')?.required).toBe(false);
  });

  it('describes the fields of list elements', () => {
    expect(byName.get('items')?.items).toEqual([
      { name: 'name', type: 'text', required: true, description: 'Name.' },
    ]);
  });
});

describe('rowOf', () => {
  it('picks values by column, as JSON for lists and null when missing', () => {
    const row = rowOf(
      {
        id: 'x',
        count: 3,
        kind: 'a',
        endedAt: null,
        client: { os: 'macOS' },
        items: [{ name: 'n' }],
        tags: [],
      },
      columnsOf(Example),
    );
    expect(row).toEqual(['x', 3, 'a', null, null, 'macOS', '[{"name":"n"}]', '[]']);
  });
});

describe('export columns', () => {
  const tables = EXPORT_TABLES.map((t) => ({ name: t.file, columns: columnsOf(t.schema) }));
  const eventFiles = EVENT_TYPES.map((type) => ({ name: type, columns: eventColumns(type) }));

  it.each([...eventFiles, ...tables])('every column of $name has a description', ({ columns }) => {
    const all = columns.flatMap((c) => [c, ...(c.items ?? [])]);
    expect(all.filter((c) => c.description.trim() === '').map((c) => c.name)).toEqual([]);
  });

  it.each(EVENT_TYPES)('payload columns of %s do not clash with the envelope', (type) => {
    const envelope = new Set(envelopeColumns().map((c) => c.name));
    expect(payloadColumns(type).filter((c) => envelope.has(c.name))).toEqual([]);
  });

  it.each(EVENT_TYPES)('a %s row has one cell per column', (type) => {
    const event = {
      ...sampleEvent(type),
      serverTs: '2026-12-11T10:00:01.000Z',
      source: 'client' as const,
      synthetic: false,
    };
    const row = eventRow(event);
    expect(row).toHaveLength(eventColumns(type).length);
    expect(row[0]).toBe(event.eventId);
  });
});

describe('renderDataDictionary', () => {
  const markdown = renderDataDictionary();

  it('has a section for every event type and table', () => {
    for (const type of EVENT_TYPES) expect(markdown).toContain(`### \`${type}\``);
    for (const table of EXPORT_TABLES) expect(markdown).toContain(`### \`${table.file}\``);
  });

  it('never has two blank lines in a row', () => {
    expect(markdown).not.toMatch(/\n\n\n/);
  });
});
