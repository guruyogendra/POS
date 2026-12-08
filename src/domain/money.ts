import { assertInteger, fromScaledInt, mulDivRound, toScaledInt } from './decimal'

/** Money is an integer number of paise. ₹1 = 100 paise. */
export type Paise = number
/** Rates are integer basis points. 1% = 100 bp; 18% = 1800 bp; 2.5% = 250 bp. */
export type BasisPoints = number

export const PAISE_PER_RUPEE = 100

export function rupeesToPaise(rupees: number | string): Paise {
  return toScaledInt(rupees, 2)
}

/** Decimal string with 2 dp, e.g. 123456 → "1234.56". Use for DB/API payloads. */
export function paiseToDecimalString(paise: Paise): string {
  assertInteger(paise, 'paise')
  return fromScaledInt(paise, 2)
}

export function paiseToRupees(paise: Paise): number {
  return Number(paiseToDecimalString(paise))
}

export function percentToBp(percent: number | string): BasisPoints {
  return toScaledInt(percent, 2)
}

export function bpToPercent(bp: BasisPoints): number {
  return Number(fromScaledInt(bp, 2))
}

/** amount × rate, rounded to the nearest paisa (half away from zero). */
export function applyRate(amount: Paise, rate: BasisPoints): Paise {
  assertInteger(amount, 'amount')
  assertInteger(rate, 'rate')
  return mulDivRound(amount, rate, 10_000)
}

/** Rounds to the nearest whole rupee (half away from zero). Returns paise. */
export function roundToRupee(amount: Paise): Paise {
  return mulDivRound(amount, 1, 100) * 100
}

export function sumPaise(values: Paise[]): Paise {
  return values.reduce((s, v) => s + v, 0)
}
