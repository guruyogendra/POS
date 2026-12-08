import { DomainError, assert } from './errors'
import { assertInteger } from './decimal'
import { MILLI, type Milli, type UomKind } from './quantity'

/** Piece-based stock per (variant, warehouse). Quantities are milli-units (always whole pieces). */
export interface PieceStockLevel {
  variantId: string
  warehouseId: string
  quantityMilli: Milli
}

export type StockMovementType =
  | 'receipt'
  | 'sale'
  | 'sale_return'
  | 'transfer_out'
  | 'transfer_in'
  | 'adjustment_increase'
  | 'adjustment_decrease'
  | 'damage'

export interface StockMovementDraft {
  type: StockMovementType
  variantId: string
  warehouseId: string
  rollId?: string | null
  /** Signed: positive increases stock, negative decreases it. */
  deltaMilli: Milli
  reason?: string
}

const SIGN: Record<StockMovementType, 1 | -1> = {
  receipt: 1,
  sale: -1,
  sale_return: 1,
  transfer_out: -1,
  transfer_in: 1,
  adjustment_increase: 1,
  adjustment_decrease: -1,
  damage: -1,
}

export function movementSign(type: StockMovementType): 1 | -1 {
  return SIGN[type]
}

function assertWholePieces(milli: Milli): void {
  if (milli % MILLI !== 0) throw new DomainError('PIECES_MUST_BE_WHOLE', 'Piece quantities must be whole numbers')
}

/** Applies a movement to a piece stock level; never allows negative stock. */
export function applyPieceMovement(level: PieceStockLevel, type: StockMovementType, quantityMilli: Milli): {
  level: PieceStockLevel
  movement: StockMovementDraft
} {
  assertInteger(quantityMilli, 'quantity')
  assert(quantityMilli > 0, 'QUANTITY_NOT_POSITIVE', 'Quantity must be greater than zero')
  assertWholePieces(quantityMilli)
  const delta = SIGN[type] * quantityMilli
  const next = level.quantityMilli + delta
  if (next < 0) {
    throw new DomainError(
      'INSUFFICIENT_STOCK',
      `Insufficient stock: ${level.quantityMilli / MILLI} available, ${quantityMilli / MILLI} requested`,
    )
  }
  return {
    level: { ...level, quantityMilli: next },
    movement: { type, variantId: level.variantId, warehouseId: level.warehouseId, deltaMilli: delta },
  }
}

/** Transfers pieces between warehouses: produces a matched transfer_out / transfer_in pair. */
export function transferPieces(
  from: PieceStockLevel,
  to: PieceStockLevel,
  quantityMilli: Milli,
): { from: PieceStockLevel; to: PieceStockLevel; movements: [StockMovementDraft, StockMovementDraft] } {
  assert(from.variantId === to.variantId, 'VARIANT_MISMATCH', 'Transfer must be for the same product variant')
  assert(from.warehouseId !== to.warehouseId, 'SAME_WAREHOUSE', 'Source and destination warehouses must differ')
  const out = applyPieceMovement(from, 'transfer_out', quantityMilli)
  const inn = applyPieceMovement(to, 'transfer_in', quantityMilli)
  return { from: out.level, to: inn.level, movements: [out.movement, inn.movement] }
}

/** Sets a counted quantity; returns the adjustment movement needed (or null if unchanged). */
export function adjustPieceStockTo(
  level: PieceStockLevel,
  countedMilli: Milli,
  reason: string,
): { level: PieceStockLevel; movement: StockMovementDraft } | null {
  assertInteger(countedMilli, 'counted')
  assert(countedMilli >= 0, 'NEGATIVE_STOCK', 'Counted quantity cannot be negative')
  assertWholePieces(countedMilli)
  assert(reason.trim().length > 0, 'REASON_REQUIRED', 'A reason is required for stock adjustments')
  const delta = countedMilli - level.quantityMilli
  if (delta === 0) return null
  return {
    level: { ...level, quantityMilli: countedMilli },
    movement: {
      type: delta > 0 ? 'adjustment_increase' : 'adjustment_decrease',
      variantId: level.variantId,
      warehouseId: level.warehouseId,
      deltaMilli: delta,
      reason: reason.trim(),
    },
  }
}

/** Sum of signed movement deltas — used to reconcile stored stock against the movement journal. */
export function balanceFromMovements(movements: Pick<StockMovementDraft, 'deltaMilli'>[]): Milli {
  return movements.reduce((s, m) => s + m.deltaMilli, 0)
}

/** Validates that a requested sale quantity is available. */
export function validateAvailability(kind: UomKind, availableMilli: Milli, requestedMilli: Milli): void {
  if (kind === 'piece') assertWholePieces(requestedMilli)
  if (requestedMilli > availableMilli) {
    throw new DomainError('INSUFFICIENT_STOCK', 'Requested quantity exceeds available stock')
  }
}
