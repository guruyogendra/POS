import { DomainError, assert } from './errors'
import { parseIsoDate, type IsoDate } from './dates'

/**
 * Financial year label for a date. India's FY runs April–March by default
 * (startMonth = 4), labelled e.g. "2026-27". The start month is configurable.
 */
export function financialYearLabel(date: IsoDate, startMonth = 4): string {
  assert(startMonth >= 1 && startMonth <= 12, 'INVALID_FY_START', 'Financial year start month must be 1–12')
  const d = new Date(parseIsoDate(date))
  const year = d.getUTCFullYear()
  const month = d.getUTCMonth() + 1
  const startYear = startMonth === 1 ? year : month >= startMonth ? year : year - 1
  if (startMonth === 1) return String(startYear)
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`
}

export function financialYearRange(label: string, startMonth = 4): { start: IsoDate; end: IsoDate } {
  const startYear = Number(label.slice(0, 4))
  if (!Number.isInteger(startYear)) throw new DomainError('INVALID_FY', `Invalid financial year "${label}"`)
  const start = `${startYear}-${String(startMonth).padStart(2, '0')}-01`
  const endMs = Date.UTC(startYear + 1, startMonth - 1, 1) - 86_400_000
  return { start, end: new Date(endMs).toISOString().slice(0, 10) }
}

export interface InvoiceNumberFormat {
  prefix: string
  /** Zero-pad the sequence to this many digits. */
  padding: number
  /** Include the FY label, e.g. INV/2026-27/00001. */
  includeFinancialYear: boolean
  separator: string
}

export function formatInvoiceNumber(format: InvoiceNumberFormat, sequence: number, fyLabel: string): string {
  assert(Number.isInteger(sequence) && sequence > 0, 'INVALID_SEQUENCE', 'Invoice sequence must be a positive integer')
  const seq = String(sequence).padStart(format.padding, '0')
  const parts = [format.prefix, format.includeFinancialYear ? fyLabel : null, seq].filter(
    (p): p is string => p !== null && p !== '',
  )
  const value = parts.join(format.separator)
  // GST rules limit invoice numbers to 16 characters (letters, digits, '-' and '/').
  assert(value.length <= 16, 'INVOICE_NUMBER_TOO_LONG', `Invoice number "${value}" exceeds 16 characters`)
  assert(/^[A-Za-z0-9/-]+$/.test(value), 'INVOICE_NUMBER_CHARS', 'Invoice number may only contain letters, digits, "-" and "/"')
  return value
}

/** Short FY label used inside invoice numbers ("2026-27" → "26-27"); mirrors app.short_financial_year_label(). */
export function shortFinancialYearLabel(label: string): string {
  return /^\d{4}-\d{2}$/.test(label) ? `${label.slice(2, 4)}-${label.slice(5)}` : label
}
