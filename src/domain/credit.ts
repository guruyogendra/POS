import { bigDivRound } from './decimal'
import { addDays, compareIsoDates, daysBetween, maxIsoDate, type IsoDate } from './dates'
import { assert } from './errors'
import type { BasisPoints, Paise } from './money'

/**
 * Customer credit rules.
 * Defaults (from business owner): 90-day credit, 18% per annum simple interest on overdue amounts.
 * Day count: Actual/365 (Fixed) — actual calendar days, always divided by 365, also in leap years.
 * Assumptions (see BUSINESS_ASSUMPTIONS.md):
 *  - due date = invoice date + credit days
 *  - interest accrues from the day after (due date + grace days); grace defaults to 0
 *  - interest is simple (no compounding) and only on unpaid principal
 *  - a payment received on day D stops interest on the paid portion from day D
 *  - total interest is rounded once, to the nearest paisa
 */
export interface CreditPolicy {
  creditDays: number
  annualInterestBp: BasisPoints
  graceDays: number
}

export interface CreditOverrides {
  creditDays?: number | null
  annualInterestBp?: BasisPoints | null
}

export function resolveCreditPolicy(defaults: CreditPolicy, overrides: CreditOverrides = {}): CreditPolicy {
  const policy: CreditPolicy = {
    creditDays: overrides.creditDays ?? defaults.creditDays,
    annualInterestBp: overrides.annualInterestBp ?? defaults.annualInterestBp,
    graceDays: defaults.graceDays,
  }
  assert(Number.isInteger(policy.creditDays) && policy.creditDays >= 0, 'INVALID_CREDIT_DAYS', 'Credit days must be a whole number ≥ 0')
  assert(Number.isInteger(policy.graceDays) && policy.graceDays >= 0, 'INVALID_GRACE_DAYS', 'Grace days must be a whole number ≥ 0')
  assert(
    Number.isInteger(policy.annualInterestBp) && policy.annualInterestBp >= 0,
    'INVALID_INTEREST_RATE',
    'Interest rate must be ≥ 0',
  )
  return policy
}

export function computeDueDate(invoiceDate: IsoDate, creditDays: number): IsoDate {
  return addDays(invoiceDate, creditDays)
}

/** Days past due as of a date (0 if not yet due). */
export function daysOverdue(dueDate: IsoDate, asOf: IsoDate): number {
  return Math.max(0, daysBetween(dueDate, asOf))
}

/** Simple interest: principal × rate × days / 365, rounded to the paisa. */
export function simpleInterest(principalPaise: Paise, annualRateBp: BasisPoints, days: number): Paise {
  if (principalPaise <= 0 || days <= 0 || annualRateBp <= 0) return 0
  return bigDivRound(BigInt(principalPaise) * BigInt(annualRateBp) * BigInt(days), 10_000n * 365n)
}

export interface DatedAmount {
  date: IsoDate
  amountPaise: Paise
}

export interface InterestPeriod {
  from: IsoDate
  to: IsoDate
  days: number
  principalPaise: Paise
}

export interface OverdueInterestResult {
  interestPaise: Paise
  outstandingPaise: Paise
  daysOverdue: number
  interestStartDate: IsoDate
  periods: InterestPeriod[]
}

/**
 * Overdue interest on one invoice, with partial payments reducing the
 * principal from their payment date onward.
 */
export function computeOverdueInterest(params: {
  amountPaise: Paise
  dueDate: IsoDate
  payments: DatedAmount[]
  asOf: IsoDate
  policy: Pick<CreditPolicy, 'annualInterestBp' | 'graceDays'>
}): OverdueInterestResult {
  const { amountPaise, dueDate, asOf, policy } = params
  const interestStartDate = addDays(dueDate, policy.graceDays)
  const payments = [...params.payments]
    .filter((p) => compareIsoDates(p.date, asOf) <= 0)
    .sort((a, b) => compareIsoDates(a.date, b.date))

  let principal = amountPaise
  // Payments on/before the interest start date simply reduce the principal.
  let idx = 0
  while (idx < payments.length && compareIsoDates(payments[idx]!.date, interestStartDate) <= 0) {
    principal -= payments[idx]!.amountPaise
    idx++
  }
  principal = Math.max(0, principal)

  const periods: InterestPeriod[] = []
  let cursor = interestStartDate
  let weighted = 0n // Σ principal × days
  const pushPeriod = (to: IsoDate) => {
    const days = daysBetween(cursor, to)
    if (days > 0 && principal > 0) {
      periods.push({ from: cursor, to, days, principalPaise: principal })
      weighted += BigInt(principal) * BigInt(days)
    }
    cursor = maxIsoDate(cursor, to)
  }

  if (compareIsoDates(asOf, interestStartDate) > 0) {
    for (; idx < payments.length; idx++) {
      const p = payments[idx]!
      pushPeriod(p.date)
      principal = Math.max(0, principal - p.amountPaise)
    }
    pushPeriod(asOf)
  } else {
    for (; idx < payments.length; idx++) principal = Math.max(0, principal - payments[idx]!.amountPaise)
  }

  const interestPaise = policy.annualInterestBp > 0 ? bigDivRound(weighted * BigInt(policy.annualInterestBp), 10_000n * 365n) : 0
  const paid = params.payments.filter((p) => compareIsoDates(p.date, asOf) <= 0).reduce((s, p) => s + p.amountPaise, 0)
  return {
    interestPaise,
    outstandingPaise: Math.max(0, amountPaise - paid),
    daysOverdue: daysOverdue(dueDate, asOf),
    interestStartDate,
    periods,
  }
}

export type AgingBucket = 'not_due' | '1_30' | '31_60' | '61_90' | 'over_90'

export function agingBucket(dueDate: IsoDate, asOf: IsoDate): AgingBucket {
  const d = daysOverdue(dueDate, asOf)
  if (d === 0) return 'not_due'
  if (d <= 30) return '1_30'
  if (d <= 60) return '31_60'
  if (d <= 90) return '61_90'
  return 'over_90'
}

/** Whether a new credit sale fits within the customer's limit (null limit = unlimited). */
export function canExtendCredit(outstandingPaise: Paise, newAmountPaise: Paise, creditLimitPaise: Paise | null): boolean {
  return creditLimitPaise === null || outstandingPaise + newAmountPaise <= creditLimitPaise
}
