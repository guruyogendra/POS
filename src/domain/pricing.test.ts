import { describe, expect, it } from 'vitest'

import {
  bulkDiscountFor,
  effectiveDiscountBp,
  isWithinDiscountLimit,
  listPriceFor,
  priceLine,
  resolveUnitPrice,
  type BulkDiscountRule,
  type VariantPrices,
} from './pricing'
import { toMilli } from './quantity'

// Synthetic test prices — NOT real business prices.
const prices: VariantPrices = { retailPaise: 25_000, wholesalePaise: 21_000, minimumPaise: 19_000 }

describe('tiered prices', () => {
  it('uses different retail and wholesale prices', () => {
    expect(listPriceFor(prices, 'retail')).toBe(25_000)
    expect(listPriceFor(prices, 'wholesale')).toBe(21_000)
  })

  it('never guesses a missing price', () => {
    expect(() => listPriceFor({ ...prices, wholesalePaise: null }, 'wholesale')).toThrow(/No wholesale price/)
  })
})

describe('negotiated prices', () => {
  it('uses the list price by default', () => {
    expect(resolveUnitPrice(prices, 'retail')).toEqual({
      unitPricePaise: 25_000,
      listPricePaise: 25_000,
      source: 'retail',
      requiresApproval: false,
    })
  })

  it('accepts a negotiated price at or above the minimum', () => {
    const r = resolveUnitPrice(prices, 'wholesale', 19_000)
    expect(r).toMatchObject({ unitPricePaise: 19_000, listPricePaise: 21_000, source: 'negotiated', requiresApproval: false })
  })

  it('flags negotiated prices below the minimum for approval', () => {
    expect(resolveUnitPrice(prices, 'wholesale', 18_999).requiresApproval).toBe(true)
  })

  it('does not flag when no minimum is configured', () => {
    expect(resolveUnitPrice({ ...prices, minimumPaise: null }, 'retail', 1).requiresApproval).toBe(false)
  })

  it('rejects negative prices', () => {
    expect(() => resolveUnitPrice(prices, 'retail', -1)).toThrow()
  })
})

describe('bulk discounts', () => {
  const rules: BulkDiscountRule[] = [
    { id: 'a', minQuantityMilli: toMilli(50), discountBp: 200, tier: null, isActive: true },
    { id: 'b', minQuantityMilli: toMilli(100), discountBp: 500, tier: 'wholesale', isActive: true },
    { id: 'c', minQuantityMilli: toMilli(10), discountBp: 900, tier: null, isActive: false },
  ]

  it('picks the best applicable active rule', () => {
    expect(bulkDiscountFor(rules, 'wholesale', toMilli(120))?.id).toBe('b')
    expect(bulkDiscountFor(rules, 'retail', toMilli(120))?.id).toBe('a')
    expect(bulkDiscountFor(rules, 'retail', toMilli(49))).toBeNull()
  })

  it('ignores inactive rules', () => {
    expect(bulkDiscountFor(rules, 'retail', toMilli(20))).toBeNull()
  })
})

describe('line pricing and discounts', () => {
  it('computes meter-based amounts: 12.5 m × ₹250.00 = ₹3,125.00', () => {
    expect(priceLine(toMilli('12.5'), 25_000)).toEqual({ grossPaise: 312_500, discountPaise: 0, netPaise: 312_500 })
  })

  it('rounds fractional paise: 0.333 m × ₹10.00 = ₹3.33', () => {
    expect(priceLine(333, 1000).grossPaise).toBe(333)
  })

  it('applies percentage then flat discount', () => {
    expect(priceLine(toMilli(3), 120_000, { percentBp: 1000, amountPaise: 5000 })).toEqual({
      grossPaise: 360_000,
      discountPaise: 41_000,
      netPaise: 319_000,
    })
  })

  it('rejects discounts above 100% or above the line value', () => {
    expect(() => priceLine(1000, 1000, { percentBp: 10_001 })).toThrow()
    expect(() => priceLine(1000, 1000, { amountPaise: 1001 })).toThrow(/exceed/)
  })

  it('measures effective discount against list price and role limits', () => {
    const bp = effectiveDiscountBp(toMilli(10), 25_000, 225_000)
    expect(bp).toBe(1000)
    expect(isWithinDiscountLimit(bp, 1000)).toBe(true)
    expect(isWithinDiscountLimit(bp, 999)).toBe(false)
    expect(isWithinDiscountLimit(bp, null)).toBe(true)
  })
})
