import { CURRENCY, LOCALE, TIME_ZONE } from '@/config/app'

const currencyFormatter = new Intl.NumberFormat(LOCALE, {
  style: 'currency',
  currency: CURRENCY,
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

/** Formats an amount in rupees for display only (e.g. ₹1,23,456.00). */
export function formatCurrency(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) return '—'
  return currencyFormatter.format(amount)
}

/** Formats a quantity with a fixed number of decimals (e.g. meters to 2 dp). */
export function formatQuantity(value: number, fractionDigits = 2): string {
  return new Intl.NumberFormat(LOCALE, {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(value)
}

/** Meters (2–3 dp) or whole pieces, with unit. */
export function formatStock(value: number, uom: 'meter' | 'piece'): string {
  if (uom === 'piece') return `${formatQuantity(value, 0)} pcs`
  const hasMm = Math.round(value * 1000) % 10 !== 0
  return `${formatQuantity(value, hasMm ? 3 : 2)} m`
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—'
  return `${formatQuantity(value, value % 1 === 0 ? 0 : 2)}%`
}

/** 'YYYY-MM-DD' (date-only) → '09 Dec 2026'. Date-only strings are not shifted by timezone. */
export function formatDate(isoDate: string | null | undefined): string {
  if (!isoDate) return '—'
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number)
  if (!y || !m || !d) return isoDate
  return new Intl.DateTimeFormat(LOCALE, { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(y, m - 1, d)),
  )
}

/** Timestamp → '09 Dec 2026, 14:05' in India time. */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat(LOCALE, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: TIME_ZONE,
  }).format(date)
}
