import type { Cell } from '@tunnelma/shared';

/**
 * CSV as pandas and R read it reliably (adapted from the study kit): RFC 4180, UTF-8, LF line
 * ends, a header row, an empty field for missing values, true/false for booleans, numbers in
 * their shortest exact form and never -0.
 */
export function csvLine(cells: readonly (Cell | string)[]): string {
  return `${cells.map(csvField).join(',')}\n`;
}

function csvField(value: Cell | string): string {
  if (value === null) return '';
  if (typeof value === 'number') return Object.is(value, -0) ? '0' : String(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}
