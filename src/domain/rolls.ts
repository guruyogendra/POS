import { DomainError, assert } from './errors'
import { assertInteger } from './decimal'
import type { Milli } from './quantity'

/**
 * Roll lifecycle:
 *  available → (cuts) → available | remnant | depleted
 *  any non-depleted → damaged (whole roll written off)
 * A roll is "remnant" when its remaining length is above zero but below the
 * business-configured remnant threshold (null threshold = feature disabled).
 */
/** in_transit = dispatched to another location, not yet received (not sellable). */
export type RollStatus = 'available' | 'remnant' | 'depleted' | 'damaged' | 'in_transit'

export interface RollState {
  id: string
  rollCode: string
  originalLengthMilli: Milli
  remainingLengthMilli: Milli
  status: RollStatus
}

export interface RollRules {
  /** Remaining lengths strictly below this (and > 0) are classified as remnants. null = disabled. */
  remnantThresholdMilli: Milli | null
}

export type RollMovementKind = 'cut_sale' | 'damage' | 'adjustment_decrease' | 'adjustment_increase'

export interface RollMovement {
  rollId: string
  kind: RollMovementKind
  /** Signed change in remaining length. Negative = stock leaves the roll. */
  deltaMilli: Milli
  remainingAfterMilli: Milli
}

export interface RollChangeResult {
  roll: RollState
  movement: RollMovement
}

export function validateNewRoll(originalLengthMilli: Milli): void {
  assertInteger(originalLengthMilli, 'originalLength')
  assert(originalLengthMilli > 0, 'ROLL_LENGTH_NOT_POSITIVE', 'Roll length must be greater than zero')
}

export function classifyRoll(remainingMilli: Milli, rules: RollRules, current: RollStatus): RollStatus {
  if (current === 'damaged') return 'damaged'
  if (remainingMilli === 0) return 'depleted'
  if (rules.remnantThresholdMilli !== null && remainingMilli < rules.remnantThresholdMilli) return 'remnant'
  return 'available'
}

function assertSellable(roll: RollState): void {
  if (roll.status === 'damaged') {
    throw new DomainError('ROLL_DAMAGED', `Roll ${roll.rollCode} is marked damaged and cannot be sold`)
  }
  if (roll.status === 'depleted' || roll.remainingLengthMilli === 0) {
    throw new DomainError('ROLL_DEPLETED', `Roll ${roll.rollCode} has no remaining length`)
  }
}

function decrease(
  roll: RollState,
  lengthMilli: Milli,
  kind: RollMovementKind,
  rules: RollRules,
): RollChangeResult {
  assertInteger(lengthMilli, 'length')
  assert(lengthMilli > 0, 'QUANTITY_NOT_POSITIVE', 'Length must be greater than zero')
  if (lengthMilli > roll.remainingLengthMilli) {
    throw new DomainError(
      'INSUFFICIENT_ROLL_LENGTH',
      `Roll ${roll.rollCode} has only ${roll.remainingLengthMilli / 1000} m remaining`,
    )
  }
  const remaining = roll.remainingLengthMilli - lengthMilli
  const next: RollState = { ...roll, remainingLengthMilli: remaining, status: classifyRoll(remaining, rules, roll.status) }
  return { roll: next, movement: { rollId: roll.id, kind, deltaMilli: -lengthMilli, remainingAfterMilli: remaining } }
}

/** Cuts `lengthMilli` from a roll for a sale. Example: 100 m − 12 m → 88 m. */
export function cutRoll(roll: RollState, lengthMilli: Milli, rules: RollRules): RollChangeResult {
  assertSellable(roll)
  return decrease(roll, lengthMilli, 'cut_sale', rules)
}

/** Writes off a damaged portion of a roll (the rest stays sellable). */
export function recordRollDamage(roll: RollState, lengthMilli: Milli, rules: RollRules): RollChangeResult {
  assert(roll.status !== 'damaged', 'ROLL_DAMAGED', `Roll ${roll.rollCode} is already written off`)
  return decrease(roll, lengthMilli, 'damage', rules)
}

/** Marks the entire remaining length as damaged. */
export function markRollDamaged(roll: RollState): RollChangeResult {
  assert(roll.status !== 'damaged', 'ROLL_DAMAGED', `Roll ${roll.rollCode} is already written off`)
  const delta = -roll.remainingLengthMilli
  return {
    roll: { ...roll, remainingLengthMilli: 0, status: 'damaged' },
    movement: { rollId: roll.id, kind: 'damage', deltaMilli: delta, remainingAfterMilli: 0 },
  }
}

/**
 * Stock-count correction. Remaining length may never go below 0 or above the
 * original length (a roll cannot grow beyond what was received).
 */
export function adjustRoll(roll: RollState, newRemainingMilli: Milli, rules: RollRules): RollChangeResult {
  assertInteger(newRemainingMilli, 'newRemaining')
  assert(roll.status !== 'damaged', 'ROLL_DAMAGED', `Roll ${roll.rollCode} is written off`)
  assert(newRemainingMilli >= 0, 'NEGATIVE_STOCK', 'Remaining length cannot be negative')
  assert(
    newRemainingMilli <= roll.originalLengthMilli,
    'EXCEEDS_ORIGINAL_LENGTH',
    'Remaining length cannot exceed the original roll length',
  )
  const delta = newRemainingMilli - roll.remainingLengthMilli
  assert(delta !== 0, 'NO_CHANGE', 'Adjustment does not change the remaining length')
  return {
    roll: { ...roll, remainingLengthMilli: newRemainingMilli, status: classifyRoll(newRemainingMilli, rules, roll.status) },
    movement: {
      rollId: roll.id,
      kind: delta > 0 ? 'adjustment_increase' : 'adjustment_decrease',
      deltaMilli: delta,
      remainingAfterMilli: newRemainingMilli,
    },
  }
}

/** Total sellable length across rolls (excludes damaged/depleted). */
export function sellableLength(rolls: RollState[]): Milli {
  return rolls
    .filter((r) => r.status === 'available' || r.status === 'remnant')
    .reduce((s, r) => s + r.remainingLengthMilli, 0)
}

/**
 * Suggests rolls to fulfil a length: prefers a single roll that covers the
 * whole cut (smallest sufficient roll, to keep long rolls intact); otherwise
 * returns null — customers usually expect one continuous piece, so splitting
 * across rolls is an explicit cashier decision.
 */
export function suggestRollForCut(rolls: RollState[], lengthMilli: Milli): RollState | null {
  const candidates = rolls
    .filter((r) => (r.status === 'available' || r.status === 'remnant') && r.remainingLengthMilli >= lengthMilli)
    .sort((a, b) => a.remainingLengthMilli - b.remainingLengthMilli)
  return candidates[0] ?? null
}
