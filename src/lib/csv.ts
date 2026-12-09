/**
 * Shared CSV helpers for every export/import in the app.
 * Exports neutralise spreadsheet formula injection: a text cell starting with
 * = + - @ TAB or CR is prefixed with an apostrophe so Excel/Sheets treat it as
 * text. Imports strip that guard again, so export → import round-trips exactly.
 */
export type CsvCell = string | number | boolean | null | undefined

const FORMULA_START = /^[=+\-@\t\r]/
const NEEDS_QUOTES = /[",\r\n]|^\s|\s$/

export function csvEscape(value: CsvCell): string {
  if (value === null || value === undefined) return ''
  let s = String(value)
  if (typeof value === 'string' && FORMULA_START.test(s)) s = `'${s}`
  return NEEDS_QUOTES.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** Rows → CSV text with CRLF line endings (Excel friendly). */
export function toCsvText(rows: CsvCell[][], trailingNewline = true): string {
  const body = rows.map((r) => r.map(csvEscape).join(',')).join('\r\n')
  return trailingNewline ? `${body}\r\n` : body
}

/** Removes the export-side formula guard from an imported cell. */
export function stripFormulaGuard(cell: string): string {
  return /^'[=+\-@\t\r]/.test(cell) ? cell.slice(1) : cell
}

/** Browser download of CSV text (UTF-8 with BOM so Excel shows ₹ and Indian names correctly). */
export function downloadCsvText(filename: string, text: string): void {
  const blob = new Blob(['\uFEFF', text], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
