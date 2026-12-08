import { CURRENCY, LOCALE } from '@/config/app'

const currencyFormatter = new Intl.NumberFormat(LOCALE, {
  style: 'currency',
  currency: CURRENCY,
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

/** Formats an amount in rupees for display only (e.g. ₹1,23,456.00). */
export function formatCurrency(amount: number): string {
  return currencyFormatter.format(amount)
}

/** Formats a quantity with a fixed number of decimals (e.g. meters to 2 dp). */
export function formatQuantity(value: number, fractionDigits = 2): string {
  return new Intl.NumberFormat(LOCALE, {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(value)
}
