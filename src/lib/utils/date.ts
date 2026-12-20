/**
 * Date utility functions for consistent formatting across the application
 */

/**
 * Formats a date to match SQLite's CURRENT_TIMESTAMP format (YYYY-MM-DD HH:MM:SS)
 * Use this for any date that will be stored in a column with a CURRENT_TIMESTAMP default
 * 
 * @param date The date to format (defaults to current date/time)
 * @returns A string in the format "YYYY-MM-DD HH:MM:SS"
 */
export function formatSqliteTimestamp(date: Date = new Date()): string {
  return date.toISOString().replace('T', ' ').substring(0, 19);
}

/**
 * Formats a date as YYYY-MM-DD (useful for date-only fields)
 * 
 * @param date The date to format (defaults to current date)
 * @returns A string in the format "YYYY-MM-DD"
 */
export function formatDateOnly(date: Date = new Date()): string {
  return date.toISOString().split('T')[0];
}

/**
 * Parse a SQLite UTC timestamp ("YYYY-MM-DD HH:MM:SS") or ISO timestamp string
 * into a Date, interpreting timestamps without an explicit offset as UTC.
 */
export function parseSqliteUtcTimestamp(value: string | null | undefined): Date | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  let normalized = trimmed;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    normalized = `${trimmed}T00:00:00Z`;
  } else if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(trimmed)) {
    normalized = `${trimmed.replace(' ', 'T')}Z`;
  } else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(trimmed)) {
    normalized = `${trimmed}Z`;
  }

  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}
