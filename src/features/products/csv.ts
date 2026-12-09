import { csvEscape, toCsvText } from '@/lib/csv'

/**
 * Small RFC 4180 CSV reader/writer (no dependencies).
 * - Fields may be quoted with "; a quote inside a quoted field is written "".
 * - Quoted fields may contain commas and line breaks.
 * - Accepts CRLF, LF or CR line endings and strips a leading UTF-8 BOM.
 */

export function parseCsv(text: string): string[][] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  let fieldStarted = false
  let i = 0

  const endField = () => {
    row.push(field)
    field = ''
    fieldStarted = false
  }
  const endRow = () => {
    endField()
    rows.push(row)
    row = []
  }

  while (i < src.length) {
    const ch = src[i]
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"'
          i += 2
          continue
        }
        inQuotes = false
        i++
        continue
      }
      field += ch
      i++
      continue
    }
    if (ch === '"' && !fieldStarted && field === '') {
      inQuotes = true
      fieldStarted = true
      i++
      continue
    }
    if (ch === ',') {
      endField()
      i++
      continue
    }
    if (ch === '\r' || ch === '\n') {
      endRow()
      i += ch === '\r' && src[i + 1] === '\n' ? 2 : 1
      continue
    }
    field += ch
    fieldStarted = true
    i++
  }
  // Last row (no trailing newline), unless the input ended exactly after a line break.
  if (field !== '' || fieldStarted || row.length > 0) endRow()
  return rows
}

/** One CSV field, quoted when needed and guarded against spreadsheet formula injection (shared helper). */
export const csvField = (value: string | number | boolean | null | undefined): string => csvEscape(value)

/** Serialises rows with CRLF line endings (Excel friendly). */
export function toCsv(rows: (string | number | boolean | null | undefined)[][]): string {
  return toCsvText(rows)
}

/** True when every field of the row is blank (such rows are ignored on import). */
export const isBlankRow = (row: string[]): boolean => row.every((f) => f.trim() === '')
