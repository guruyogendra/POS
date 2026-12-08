import { DomainError } from './errors'

/**
 * Calendar dates are ISO strings "YYYY-MM-DD" (no time, no timezone) so that
 * day arithmetic is never affected by the browser's timezone.
 */
export type IsoDate = string

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const MS_PER_DAY = 86_400_000

export function parseIsoDate(date: IsoDate): number {
  const m = ISO_RE.exec(date)
  if (!m) throw new DomainError('INVALID_DATE', `Invalid date "${date}" (expected YYYY-MM-DD)`)
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const ms = Date.UTC(y, mo - 1, d)
  const check = new Date(ms)
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) {
    throw new DomainError('INVALID_DATE', `Invalid calendar date "${date}"`)
  }
  return ms
}

export function formatIsoDate(ms: number): IsoDate {
  return new Date(ms).toISOString().slice(0, 10)
}

export function addDays(date: IsoDate, days: number): IsoDate {
  return formatIsoDate(parseIsoDate(date) + days * MS_PER_DAY)
}

/** Whole days from `from` to `to` (positive if `to` is later). */
export function daysBetween(from: IsoDate, to: IsoDate): number {
  return Math.round((parseIsoDate(to) - parseIsoDate(from)) / MS_PER_DAY)
}

export function compareIsoDates(a: IsoDate, b: IsoDate): number {
  return parseIsoDate(a) - parseIsoDate(b)
}

export function maxIsoDate(a: IsoDate, b: IsoDate): IsoDate {
  return compareIsoDates(a, b) >= 0 ? a : b
}

/** Today's date in India (Asia/Kolkata), as YYYY-MM-DD. */
export function todayInIndia(now: Date = new Date()): IsoDate {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now)
}
