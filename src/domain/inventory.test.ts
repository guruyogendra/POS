import { describe, expect, it } from 'vitest'

import { formatQuantityWithUnit, parseQuantity, toMilli } from './quantity'
import {
  adjustRoll,
  cutRoll,
  markRollDamaged,
  recordRollDamage,
  sellableLength,
  suggestRollForCut,
  validateNewRoll,
  type RollState,
} from './rolls'
import {
  adjustPieceStockTo,
  applyPieceMovement,
  balanceFromMovements,
  transferPieces,
  validateAvailability,
  type PieceStockLevel,
} from './stock'

const noRemnants = { remnantThresholdMilli: null }
const remnantBelow5m = { remnantThresholdMilli: toMilli(5) }

function roll(overrides: Partial<RollState> = {}): RollState {
  return {
    id: 'r1',
    rollCode: 'R-TEST-0001',
    originalLengthMilli: toMilli(100),
    remainingLengthMilli: toMilli(100),
    status: 'available',
    ...overrides,
  }
}

describe('meter quantities', () => {
  it('parses meters with up to 3 decimals', () => {
    expect(parseQuantity('12.5', 'meter')).toBe(12_500)
    expect(parseQuantity('0.75', 'meter')).toBe(750)
  })

  it('rejects zero/negative quantities and fractional pieces', () => {
    expect(() => parseQuantity('0', 'meter')).toThrow(/greater than zero/)
    expect(() => parseQuantity('-1', 'meter')).toThrow()
    expect(() => parseQuantity('1.5', 'piece')).toThrow(/whole/)
    expect(parseQuantity('3', 'piece')).toBe(3000)
  })

  it('formats quantities', () => {
    expect(formatQuantityWithUnit(12_500, 'meter')).toBe('12.50 m')
    expect(formatQuantityWithUnit(12_345, 'meter')).toBe('12.345 m')
    expect(formatQuantityWithUnit(1000, 'piece')).toBe('1 pc')
    expect(formatQuantityWithUnit(3000, 'piece')).toBe('3 pcs')
  })
})

describe('roll inventory', () => {
  it('100 m roll − 12 m sale = 88 m remaining', () => {
    const { roll: after, movement } = cutRoll(roll(), toMilli(12), noRemnants)
    expect(after.remainingLengthMilli).toBe(toMilli(88))
    expect(after.status).toBe('available')
    expect(movement).toEqual({ rollId: 'r1', kind: 'cut_sale', deltaMilli: -12_000, remainingAfterMilli: 88_000 })
  })

  it('supports successive partial cuts with decimal meters', () => {
    let r = roll()
    for (const cut of ['12', '7.5', '0.25']) r = cutRoll(r, toMilli(cut), noRemnants).roll
    expect(r.remainingLengthMilli).toBe(toMilli('80.25'))
  })

  it('marks a roll depleted when fully cut', () => {
    const { roll: after } = cutRoll(roll(), toMilli(100), noRemnants)
    expect(after.remainingLengthMilli).toBe(0)
    expect(after.status).toBe('depleted')
    expect(() => cutRoll(after, 1, noRemnants)).toThrow(/no remaining length/)
  })

  it('classifies short leftovers as remnants when a threshold is configured', () => {
    const { roll: after } = cutRoll(roll(), toMilli(96), remnantBelow5m)
    expect(after.status).toBe('remnant')
    // remnants can still be sold
    expect(cutRoll(after, toMilli(4), remnantBelow5m).roll.status).toBe('depleted')
  })

  it('never classifies remnants when the threshold is disabled', () => {
    expect(cutRoll(roll(), toMilli('99.9'), noRemnants).roll.status).toBe('available')
  })

  it('prevents cutting more than the remaining length (no negative stock)', () => {
    expect(() => cutRoll(roll({ remainingLengthMilli: toMilli(10) }), toMilli('10.001'), noRemnants)).toThrow(
      /only 10 m remaining/,
    )
  })

  it('rejects zero, negative and non-integer cut lengths', () => {
    expect(() => cutRoll(roll(), 0, noRemnants)).toThrow()
    expect(() => cutRoll(roll(), -5, noRemnants)).toThrow()
    expect(() => cutRoll(roll(), 1.5, noRemnants)).toThrow(/integer/)
  })

  it('does not sell from damaged rolls', () => {
    const damaged = markRollDamaged(roll()).roll
    expect(damaged.status).toBe('damaged')
    expect(damaged.remainingLengthMilli).toBe(0)
    expect(() => cutRoll(damaged, 1000, noRemnants)).toThrow(/damaged/)
  })

  it('records partial damage without writing off the roll', () => {
    const { roll: after, movement } = recordRollDamage(roll(), toMilli(3), noRemnants)
    expect(after.remainingLengthMilli).toBe(toMilli(97))
    expect(after.status).toBe('available')
    expect(movement.kind).toBe('damage')
  })

  it('adjusts remaining length within [0, original]', () => {
    const r = roll({ remainingLengthMilli: toMilli(50) })
    expect(adjustRoll(r, toMilli(48), noRemnants).movement).toMatchObject({ kind: 'adjustment_decrease', deltaMilli: -2000 })
    expect(adjustRoll(r, toMilli(51), noRemnants).movement.kind).toBe('adjustment_increase')
    expect(() => adjustRoll(r, toMilli(101), noRemnants)).toThrow(/original/)
    expect(() => adjustRoll(r, -1, noRemnants)).toThrow(/negative/)
    expect(() => adjustRoll(r, toMilli(50), noRemnants)).toThrow(/does not change/)
  })

  it('validates new roll lengths', () => {
    expect(() => validateNewRoll(0)).toThrow()
    expect(() => validateNewRoll(toMilli(50))).not.toThrow()
  })

  it('sums sellable length and suggests the smallest sufficient roll', () => {
    const rolls = [
      roll({ id: 'a', remainingLengthMilli: toMilli(40) }),
      roll({ id: 'b', remainingLengthMilli: toMilli(15) }),
      roll({ id: 'c', remainingLengthMilli: toMilli(3), status: 'remnant' }),
      roll({ id: 'd', remainingLengthMilli: 0, status: 'damaged' }),
    ]
    expect(sellableLength(rolls)).toBe(toMilli(58))
    expect(suggestRollForCut(rolls, toMilli(12))?.id).toBe('b')
    expect(suggestRollForCut(rolls, toMilli(2))?.id).toBe('c')
    expect(suggestRollForCut(rolls, toMilli(41))).toBeNull()
  })
})

describe('piece inventory', () => {
  const level: PieceStockLevel = { variantId: 'v1', warehouseId: 'w1', quantityMilli: 10_000 }

  it('applies receipts and sales', () => {
    const afterReceipt = applyPieceMovement(level, 'receipt', 5000).level
    expect(afterReceipt.quantityMilli).toBe(15_000)
    const sale = applyPieceMovement(afterReceipt, 'sale', 4000)
    expect(sale.level.quantityMilli).toBe(11_000)
    expect(sale.movement.deltaMilli).toBe(-4000)
  })

  it('prevents negative piece stock', () => {
    expect(() => applyPieceMovement(level, 'sale', 11_000)).toThrow(/Insufficient stock: 10 available, 11 requested/)
  })

  it('rejects fractional pieces', () => {
    expect(() => applyPieceMovement(level, 'sale', 1500)).toThrow(/whole/)
  })

  it('transfers between warehouses with matched movements', () => {
    const to: PieceStockLevel = { variantId: 'v1', warehouseId: 'w2', quantityMilli: 0 }
    const result = transferPieces(level, to, 4000)
    expect(result.from.quantityMilli).toBe(6000)
    expect(result.to.quantityMilli).toBe(4000)
    expect(balanceFromMovements(result.movements)).toBe(0)
    expect(() => transferPieces(level, level, 1000)).toThrow(/differ/)
    expect(() => transferPieces(level, to, 20_000)).toThrow(/Insufficient/)
  })

  it('creates adjustment movements from stock counts', () => {
    expect(adjustPieceStockTo(level, 8000, 'Stock count')?.movement).toMatchObject({
      type: 'adjustment_decrease',
      deltaMilli: -2000,
      reason: 'Stock count',
    })
    expect(adjustPieceStockTo(level, 10_000, 'Stock count')).toBeNull()
    expect(() => adjustPieceStockTo(level, 8000, '  ')).toThrow(/reason/)
    expect(() => adjustPieceStockTo(level, -1000, 'x')).toThrow(/negative/)
  })

  it('validates availability for sales', () => {
    expect(() => validateAvailability('meter', 5000, 5001)).toThrow(/exceeds/)
    expect(() => validateAvailability('meter', 5000, 5000)).not.toThrow()
    expect(() => validateAvailability('piece', 5000, 1500)).toThrow(/whole/)
  })

  it('reconciles a balance from the movement journal', () => {
    expect(balanceFromMovements([{ deltaMilli: 10_000 }, { deltaMilli: -3000 }, { deltaMilli: -2000 }])).toBe(5000)
  })
})
