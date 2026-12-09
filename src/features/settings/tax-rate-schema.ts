import { compareIsoDates } from '@/domain/dates'

/**
 * Client-side checks for GST rate management. The database (set_tax_rate,
 * tax_rate_versions constraints) enforces the same rules; these only give
 * early, readable feedback. No rate values are suggested or pre-filled.
 */

const RATE_RE = /^\d{1,3}(\.\d{1,2})?$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export const RATE_NOTE_MAX = 500

export function rateError(raw: string): string | null {
  const v = raw.trim()
  if (v === '') return 'Enter the rate'
  if (!RATE_RE.test(v) || Number(v) > 100) return 'Rate must be between 0 and 100 with at most 2 decimals'
  return null
}

export type FieldErrors<K extends string> = Partial<Record<K, string>>

export function validateNewTaxRate(d: { name: string; rate: string }): FieldErrors<'name' | 'rate'> {
  const errors: FieldErrors<'name' | 'rate'> = {}
  const name = d.name.trim()
  if (!name) errors.name = 'Name is required'
  else if (name.length > 60) errors.name = 'At most 60 characters'
  const r = rateError(d.rate)
  if (r) errors.rate = r
  return errors
}

export function validateTaxRateEdit(d: { name: string }): FieldErrors<'name'> {
  const name = d.name.trim()
  if (!name) return { name: 'Name is required' }
  if (name.length > 60) return { name: 'At most 60 characters' }
  return {}
}

export function validateRateChange(
  d: { rate: string; effectiveFrom: string; note: string },
  today: string,
): FieldErrors<'rate' | 'effectiveFrom' | 'note'> {
  const errors: FieldErrors<'rate' | 'effectiveFrom' | 'note'> = {}
  const r = rateError(d.rate)
  if (r) errors.rate = r
  if (!DATE_RE.test(d.effectiveFrom)) errors.effectiveFrom = 'Choose the date the new rate takes effect'
  else if (compareIsoDates(d.effectiveFrom, today) < 0) {
    errors.effectiveFrom = 'Rate changes cannot be backdated — issued invoices keep the rate they were billed at'
  }
  const note = d.note.trim()
  if (note.length < 3) errors.note = 'Give the reason (e.g. the government notification or your accountant’s advice)'
  else if (note.length > RATE_NOTE_MAX) errors.note = `At most ${RATE_NOTE_MAX} characters`
  return errors
}

export const hasErrors = (e: object) => Object.keys(e).length > 0
