import { DomainError } from './errors'

/**
 * Exact fixed-point helpers. All business arithmetic uses integers:
 *  - money in paise          (scale 2)
 *  - quantities in milli-units (scale 3; for meters = millimetres)
 *  - rates in basis points   (scale 2 percent → 18% = 1800 bp)
 * Intermediate products use BigInt so nothing loses precision.
 */

const DECIMAL_RE = /^([+-])?(\d*)(?:\.(\d*))?$/

/** Parses a decimal string/number into an integer scaled by 10^scale, rounding half away from zero. */
export function toScaledInt(value: number | string, scale: number): number {
  let text: string
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new DomainError('INVALID_NUMBER', `Not a finite number: ${value}`)
    // toFixed avoids exponent notation; extra digits let us round correctly.
    text = value.toFixed(Math.min(scale + 6, 20))
  } else {
    text = value.trim().replace(/,/g, '')
  }
  const match = DECIMAL_RE.exec(text)
  if (!match || (match[2] === '' && (match[3] ?? '') === '')) {
    throw new DomainError('INVALID_NUMBER', `Not a valid decimal number: "${value}"`)
  }
  const sign = match[1] === '-' ? -1n : 1n
  const intPart = match[2] || '0'
  const frac = match[3] ?? ''
  const kept = (frac + '0'.repeat(scale)).slice(0, scale)
  const nextDigit = frac.length > scale ? Number(frac[scale]) : 0
  let scaled = BigInt(intPart) * 10n ** BigInt(scale) + BigInt(kept || '0')
  if (nextDigit >= 5) scaled += 1n
  const result = sign * scaled
  if (result > BigInt(Number.MAX_SAFE_INTEGER) || result < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new DomainError('NUMBER_TOO_LARGE', `Number out of range: ${value}`)
  }
  return Number(result) || 0 // normalise -0
}

/** Formats a scaled integer back to a decimal string with exactly `scale` decimals. */
export function fromScaledInt(value: number, scale: number): string {
  const negative = value < 0
  const abs = BigInt(Math.abs(value))
  const base = 10n ** BigInt(scale)
  const whole = abs / base
  const frac = (abs % base).toString().padStart(scale, '0')
  return `${negative ? '-' : ''}${whole}${scale > 0 ? `.${frac}` : ''}`
}

/** Computes round(a * b / c) with half-away-from-zero rounding, exactly. */
export function mulDivRound(a: number, b: number, c: number): number {
  if (c === 0) throw new DomainError('DIVIDE_BY_ZERO', 'Division by zero')
  return bigDivRound(BigInt(a) * BigInt(b), BigInt(c))
}

/** round(numerator / denominator), half away from zero, for BigInt inputs. */
export function bigDivRound(numerator: bigint, denominator: bigint): number {
  if (denominator === 0n) throw new DomainError('DIVIDE_BY_ZERO', 'Division by zero')
  const negative = numerator < 0n !== denominator < 0n
  const n = numerator < 0n ? -numerator : numerator
  const d = denominator < 0n ? -denominator : denominator
  let q = n / d
  if ((n % d) * 2n >= d) q += 1n
  return Number(negative ? -q : q) || 0
}

export function assertInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new DomainError('NOT_INTEGER', `${label} must be an integer (got ${value})`)
  }
}

/** Splits `total` across `weights` proportionally so the parts sum exactly to `total` (largest remainder). */
export function allocateProportionally(total: number, weights: number[]): number[] {
  assertInteger(total, 'total')
  const weightSum = weights.reduce((s, w) => s + w, 0)
  if (weights.length === 0) return []
  if (weightSum <= 0) {
    if (total === 0) return weights.map(() => 0)
    throw new DomainError('INVALID_WEIGHTS', 'Cannot allocate a non-zero amount across zero weights')
  }
  const bigTotal = BigInt(total)
  const bigSum = BigInt(weightSum)
  const floors = weights.map((w) => (bigTotal * BigInt(w)) / bigSum)
  const remainders = weights.map((w, i) => ({ i, r: bigTotal * BigInt(w) - floors[i]! * bigSum }))
  let leftover = Number(bigTotal - floors.reduce((s, f) => s + f, 0n))
  remainders.sort((x, y) => (y.r > x.r ? 1 : y.r < x.r ? -1 : x.i - y.i))
  const result = floors.map(Number)
  for (const { i } of remainders) {
    if (leftover <= 0) break
    result[i]! += 1
    leftover -= 1
  }
  return result
}
