/**
 * One CSV cell, safe to open in a spreadsheet. A cell that starts with =, +, - or @ (or a tab or
 * carriage return, which some programs skip before looking) would be run as a formula, so it gets
 * a leading apostrophe and shows as plain text. Then the usual quoting for commas, quotes and
 * line breaks. The same rule applies to every column, including ones that "cannot" be user text.
 */
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const csvRow = (cells: unknown[]): string => `${cells.map(csvCell).join(',')}\r\n`;
