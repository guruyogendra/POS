import { fromScaledInt, toScaledInt } from './decimal'
import { DomainError } from './errors'

/** Unit-of-measure kind: fabric sold by length (meters) or by count (pieces). */
export type UomKind = 'meter' | 'piece'

/** Quantities are integer milli-units: 12.5 m → 12_500; 3 pieces → 3_000. */
export type Milli = number

export const MILLI = 1000

export function toMilli(value: number | string): Milli {
  return toScaledInt(value, 3)
}

export function fromMilli(milli: Milli): number {
  return Number(fromScaledInt(milli, 3))
}

export function milliToDecimalString(milli: Milli): string {
  return fromScaledInt(milli, 3)
}

/**
 * Parses and validates a user-entered quantity for a unit kind.
 * - meters: > 0, up to 3 decimals (rounded)
 * - pieces: > 0, whole numbers only
 */
export function parseQuantity(value: number | string, kind: UomKind): Milli {
  const milli = toMilli(value)
  if (milli <= 0) throw new DomainError('QUANTITY_NOT_POSITIVE', 'Quantity must be greater than zero')
  if (kind === 'piece' && milli % MILLI !== 0) {
    throw new DomainError('PIECES_MUST_BE_WHOLE', 'Piece quantities must be whole numbers')
  }
  return milli
}

export function formatQuantityWithUnit(milli: Milli, kind: UomKind): string {
  if (kind === 'piece') {
    const n = milli / MILLI
    return `${n} ${n === 1 ? 'pc' : 'pcs'}`
  }
  // Show 2 dp normally; 3 dp only when there is a millimetre component.
  return `${fromMilli(milli).toFixed(milli % 10 === 0 ? 2 : 3)} m`
}
