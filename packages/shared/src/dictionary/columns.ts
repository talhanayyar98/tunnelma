import { z } from 'zod';

/** One column of an export file, described for the data dictionary. */
export interface Column {
  /** Column name; nested fields use dots, such as `client.browser`. */
  name: string;
  /** Plain type name: text, integer, number, boolean, datetime, id or list. */
  type: string;
  /** False if the cell can be empty. */
  required: boolean;
  description: string;
  unit?: string;
  /** Allowed values, for fixed sets. */
  values?: string[];
  /** For lists of objects: the fields of each element. */
  items?: Column[];
}

interface JsonSchema {
  type?: string | string[];
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  enum?: unknown[];
  const?: unknown;
  format?: string;
  description?: string;
  unit?: string;
  anyOf?: JsonSchema[];
}

/** The columns of an object schema, with nested objects flattened into dotted names. */
export function columnsOf(schema: z.ZodType): Column[] {
  const json = z.toJSONSchema(schema, { io: 'output', unrepresentable: 'any' }) as JsonSchema;
  return objectColumns(json, '', true);
}

function objectColumns(schema: JsonSchema, prefix: string, parentRequired: boolean): Column[] {
  const required = new Set(schema.required ?? []);
  return Object.entries(schema.properties ?? {}).flatMap(([key, property]) =>
    propertyColumns(property, prefix + key, parentRequired && required.has(key)),
  );
}

function propertyColumns(schema: JsonSchema, name: string, required: boolean): Column[] {
  // Nullable fields come as anyOf [T, null] or type [T, "null"]: treat them as optional T.
  // The description and unit sit on the outer schema; they are read from there below.
  let inner: JsonSchema = schema;
  let nullable = false;
  if (schema.anyOf) {
    const nonNull = schema.anyOf.filter((option) => option.type !== 'null');
    nullable = nonNull.length < schema.anyOf.length;
    inner = nonNull.length === 1 && nonNull[0] ? nonNull[0] : {};
  } else if (Array.isArray(schema.type) && schema.type.includes('null')) {
    nullable = true;
    const rest = schema.type.filter((t) => t !== 'null');
    inner = { ...schema, type: rest.length === 1 && rest[0] ? rest[0] : rest };
  }
  const isRequired = required && !nullable;

  if (inner.type === 'object' && inner.properties) {
    return objectColumns(inner, `${name}.`, isRequired);
  }

  const column: Column = {
    name,
    type: typeName(inner),
    required: isRequired,
    description: inner.description ?? schema.description ?? '',
  };
  const unit = inner.unit ?? schema.unit;
  if (unit) column.unit = unit;
  const values = inner.enum ?? (inner.const === undefined ? undefined : [inner.const]);
  if (values) column.values = values.map(String);
  if (inner.type === 'array' && inner.items?.type === 'object') {
    column.items = objectColumns(inner.items, '', true);
  }
  return [column];
}

function typeName(schema: JsonSchema): string {
  if (schema.type === 'array') {
    const item = schema.items ? typeName(schema.items) : 'value';
    return schema.items?.type === 'object' ? 'list (JSON)' : `list of ${item} (JSON)`;
  }
  if (schema.format === 'date-time') return 'datetime';
  if (schema.format === 'uuid') return 'id';
  if (schema.type === 'string') return 'text';
  if (typeof schema.type === 'string') return schema.type;
  return 'value';
}

/** A cell value as it goes into a CSV file: lists and objects become JSON, missing becomes null. */
export type Cell = string | number | boolean | null;

/** Picks the values of the given columns from an object, following dotted names. */
export function rowOf(value: unknown, columns: Column[]): Cell[] {
  return columns.map((column) => {
    let current: unknown = value;
    for (const key of column.name.split('.')) {
      current = isRecord(current) ? current[key] : undefined;
    }
    if (current === undefined || current === null) return null;
    if (typeof current === 'object') return JSON.stringify(current);
    if (
      typeof current === 'string' ||
      typeof current === 'number' ||
      typeof current === 'boolean'
    ) {
      return current;
    }
    return null;
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
