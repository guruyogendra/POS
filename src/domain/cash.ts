import { DomainError } from './errors'
import type { Paise } from './money'

/**
 * Cash tendering in exact integer paise (never floating-point rupees).
 * Change is calculated for the cashier and printed on the receipt; it is NOT revenue —
 * only the amount applied to the invoice is recorded as the payment.
 */

/** Strict rupee input: digits with up to 2 decimals ("450", "450.5", "450.75"). Returns null for blank. */
export function parseRupeeInput(value: string): Paise | null {
  const v = value.trim().replace(/,/g, '')
  if (v === '') return null
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(v)) throw new DomainError('INVALID_AMOUNT', 'Enter an amount like 500 or 450.75')
  const [rupees, fraction = ''] = v.split('.')
  return Number(rupees) * 100 + Number(fraction.padEnd(2, '0'))
}

export interface CashTender {
  /** Amount applied to the invoice (≤ amount due). */
  appliedPaise: Paise
  tenderedPaise: Paise
  /** Change to hand back; never negative. */
  changePaise: Paise
  /** How much more cash is needed for a full payment (0 when enough). */
  shortPaise: Paise
  isFullPayment: boolean
}

export function evaluateCashTender(duePaise: Paise, tenderedPaise: Paise): CashTender {
  if (!Number.isSafeInteger(duePaise) || duePaise < 0) throw new DomainError('INVALID_AMOUNT', 'Amount due is invalid')
  if (!Number.isSafeInteger(tenderedPaise) || tenderedPaise < 0) throw new DomainError('INVALID_AMOUNT', 'Cash received is invalid')
  const applied = Math.min(duePaise, tenderedPaise)
  return {
    appliedPaise: applied,
    tenderedPaise,
    changePaise: Math.max(tenderedPaise - duePaise, 0),
    shortPaise: Math.max(duePaise - tenderedPaise, 0),
    isFullPayment: tenderedPaise >= duePaise,
  }
}

/**
 * Quick-cash suggestions: the exact amount, then common note amounts that cover it.
 * Each button sets the cash received to that absolute value (it never adds to or replaces
 * the amount due).
 */
export function quickCashOptions(duePaise: Paise): Paise[] {
  const notes = [10_000, 20_000, 50_000, 100_000, 200_000]
  const options = [duePaise, ...notes.filter((n) => n > duePaise)]
  // Also offer the next round ₹100 / ₹500 above the amount due (e.g. ₹1,250.25 → ₹1,300, ₹1,500).
  for (const step of [10_000, 50_000]) {
    const next = Math.ceil(duePaise / step) * step
    if (next > duePaise) options.push(next)
  }
  return [...new Set(options)].filter((p) => p > 0).sort((a, b) => a - b).slice(0, 6)
}
