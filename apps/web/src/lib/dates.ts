/** Dates as `<input type="datetime-local">` shows them: local time, to the minute. */

const pad = (n: number): string => String(n).padStart(2, '0');

/** An ISO time as the value of a datetime-local input; empty for none. */
export function toLocalInput(iso: string | null): string {
  if (iso === null) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getFullYear())}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** The value of a datetime-local input as an ISO time; null when empty or incomplete. */
export function fromLocalInput(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const d = new Date(value); // a date-time without an offset is read as local time
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** A date and time for people to read, such as "Mon 14 Dec, 10:00". */
export function readableDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}
