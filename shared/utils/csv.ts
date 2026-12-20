export const UTF8_BOM = '\uFEFF';

/**
 * Escapes a single CSV cell according to RFC 4180 and neutralizes
 * spreadsheet formula injection (`=`, `+`, `-`, `@`, tab, CR) on non-numeric strings.
 */
export function escapeCsvCell(val: string | number): string {
  let s = String(val);
  if (typeof val !== 'number' && s.length > 0 && !/^-?\d+(?:\.\d+)?$/.test(s.trim())) {
    if (/^[=+\-@\t\r]/.test(s)) {
      s = `'${s}`;
    }
  }
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Serializes headers and rows into UTF-8 with BOM CSV text using CRLF line endings.
 */
export function buildCsvContent(
  headers: string[],
  rows: Array<Array<string | number>>,
): string {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ];
  return UTF8_BOM + lines.join('\r\n');
}
