// CSV export for the Super Admin console.
//
// - UTF-8 with a byte-order mark, so Excel opens Hebrew and Arabic correctly.
// - Headers are given by the caller in the interface language.
// - Values are written as they are: no locale formatting, no translation.
//   Pass numbers as numbers (ILS in shekels with a "(₪)" header, not "₪699"),
//   dates as the API's ISO strings, states as the API's codes.
// - The caller passes the rows that match the active filters (for a
//   server-paged table: fetch every matching row first, not only the page).
// - One safety exception to "as they are": a TEXT value that starts with
//   = + - @ gets a leading apostrophe, so a spreadsheet does not run an
//   office's name as a formula. Numbers are never touched.
//
// Usage:
//   downloadCsv('offices-2026-12-05.csv',
//     [t.colName, t.colId, t.colPriceIls],
//     rows.map((o) => [o.name, o.id, o.billing.price_amount / 100]));

export type CsvValue = string | number | boolean | null | undefined;

const cell = (value: CsvValue): string => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  let text = value;
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export function toCsv(headers: string[], rows: CsvValue[][]): string {
  const lines = [headers.map(cell).join(',')];
  for (const row of rows) lines.push(row.map(cell).join(','));
  return '﻿' + lines.join('\r\n') + '\r\n';
}

export function downloadCsv(filename: string, headers: string[], rows: CsvValue[][]): void {
  const blob = new Blob([toCsv(headers, rows)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
