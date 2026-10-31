import type { FastifyReply } from 'fastify';

export type Cell = string | number | null | undefined;

// A spreadsheet runs a cell that starts with one of these as a formula. Names and references come
// from students, so a hostile value like =HYPERLINK(...) is shown as plain text instead.
const FORMULA_START = /^[=+\-@\t\r]/;

function cell(value: Cell): string {
  if (value === null || value === undefined) return '';
  let s = String(value);
  if (typeof value === 'string' && FORMULA_START.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const BYTE_ORDER_MARK = String.fromCharCode(0xfeff);

/** Rows to CSV text, with a byte-order mark so Excel reads Indian-language names correctly. */
export function toCsv(rows: Cell[][]): string {
  return `${BYTE_ORDER_MARK}${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}

export function sendCsv(reply: FastifyReply, filename: string, rows: Cell[][]) {
  return reply
    .header('content-type', 'text/csv; charset=utf-8')
    .header('content-disposition', `attachment; filename="${filename}"`)
    .send(toCsv(rows));
}

/** Paise as rupees with two decimals, for spreadsheets. */
export const rupees = (paise: number) => (paise / 100).toFixed(2);
