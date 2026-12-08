// Writes rows as CSV, exactly as given: no sums, no reordering of values, no derived columns. A cell that
// starts with = + - @ or a tab or carriage return is prefixed with an apostrophe, so a spreadsheet cannot run it
// as a formula. Lines end with CRLF (RFC 4180). Booleans are written as true or false.
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text = typeof value === 'boolean' ? (value ? 'true' : 'false') : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv<T extends object>(columns: readonly string[], rows: readonly T[]): string {
  const lines = [columns.map(csvCell).join(',')];
  for (const row of rows) lines.push(columns.map((c) => csvCell((row as Record<string, unknown>)[c])).join(","));
  return `${lines.join('\r\n')}\r\n`;
}
