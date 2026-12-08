import { assertInteger, mulDivRound } from './decimal'
import { DomainError, assert } from './errors'
import type { BasisPoints, Paise } from './money'
import { applyRate } from './money'
import type { Milli } from './quantity'

export type PriceTier = 'retail' | 'wholesale'
export type PriceSource = PriceTier | 'negotiated'

export interface VariantPrices {
  retailPaise: Paise | null
  wholesalePaise: Paise | null
  /** Floor price below which a negotiated price needs approval. null = no floor configured. */
  minimumPaise: Paise | null
}

export interface BulkDiscountRule {
  id: string
  /** Applies when line quantity ≥ this (milli-units). */
  minQuantityMilli: Milli
  discountBp: BasisPoints
  /** null = applies to both tiers. */
  tier: PriceTier | null
  isActive: boolean
}

export interface ResolvedPrice {
  unitPricePaise: Paise
  listPricePaise: Paise
  source: PriceSource
  /** True when a negotiated price is below the configured minimum; needs approval permission. */
  requiresApproval: boolean
}

/** Picks the list price for a tier. Wholesale falls back to nothing — a missing price is an error, never a guess. */
export function listPriceFor(prices: VariantPrices, tier: PriceTier): Paise {
  const price = tier === 'retail' ? prices.retailPaise : prices.wholesalePaise
  if (price === null) {
    throw new DomainError('PRICE_NOT_SET', `No ${tier} price is configured for this item`)
  }
  return price
}

export function resolveUnitPrice(
  prices: VariantPrices,
  tier: PriceTier,
  negotiatedPaise?: Paise | null,
): ResolvedPrice {
  const listPricePaise = listPriceFor(prices, tier)
  if (negotiatedPaise === undefined || negotiatedPaise === null) {
    return { unitPricePaise: listPricePaise, listPricePaise, source: tier, requiresApproval: false }
  }
  assertInteger(negotiatedPaise, 'negotiatedPrice')
  assert(negotiatedPaise >= 0, 'NEGATIVE_PRICE', 'Price cannot be negative')
  return {
    unitPricePaise: negotiatedPaise,
    listPricePaise,
    source: 'negotiated',
    requiresApproval: prices.minimumPaise !== null && negotiatedPaise < prices.minimumPaise,
  }
}

/** Highest active bulk discount whose threshold the quantity meets. */
export function bulkDiscountFor(rules: BulkDiscountRule[], tier: PriceTier, quantityMilli: Milli): BulkDiscountRule | null {
  let best: BulkDiscountRule | null = null
  for (const rule of rules) {
    if (!rule.isActive) continue
    if (rule.tier !== null && rule.tier !== tier) continue
    if (quantityMilli < rule.minQuantityMilli) continue
    if (!best || rule.discountBp > best.discountBp) best = rule
  }
  return best
}

export interface LineDiscountInput {
  /** Percentage discount in basis points (e.g. 500 = 5%). */
  percentBp?: BasisPoints
  /** Flat discount on the line in paise. Applied after the percentage. */
  amountPaise?: Paise
}

export interface PricedLine {
  grossPaise: Paise
  discountPaise: Paise
  netPaise: Paise
}

/** gross = qty × unit price; net = gross − percentage − flat discount. Never negative. */
export function priceLine(quantityMilli: Milli, unitPricePaise: Paise, discount: LineDiscountInput = {}): PricedLine {
  assertInteger(quantityMilli, 'quantity')
  assertInteger(unitPricePaise, 'unitPrice')
  assert(quantityMilli > 0, 'QUANTITY_NOT_POSITIVE', 'Quantity must be greater than zero')
  const grossPaise = mulDivRound(quantityMilli, unitPricePaise, 1000)
  const percentBp = discount.percentBp ?? 0
  const amountPaise = discount.amountPaise ?? 0
  assert(percentBp >= 0 && percentBp <= 10_000, 'INVALID_DISCOUNT', 'Discount percentage must be between 0 and 100')
  assert(amountPaise >= 0, 'INVALID_DISCOUNT', 'Discount amount cannot be negative')
  const discountPaise = applyRate(grossPaise, percentBp) + amountPaise
  assert(discountPaise <= grossPaise, 'DISCOUNT_EXCEEDS_AMOUNT', 'Discount cannot exceed the line amount')
  return { grossPaise, discountPaise, netPaise: grossPaise - discountPaise }
}

/** Effective discount of a line relative to its list value, in basis points (rounded). */
export function effectiveDiscountBp(quantityMilli: Milli, listPricePaise: Paise, netPaise: Paise): BasisPoints {
  const listValue = mulDivRound(quantityMilli, listPricePaise, 1000)
  if (listValue <= 0) return 0
  return mulDivRound(listValue - netPaise, 10_000, listValue)
}

/** Checks a discount against a role's configured maximum (null = unlimited). */
export function isWithinDiscountLimit(discountBp: BasisPoints, roleLimitBp: BasisPoints | null): boolean {
  return roleLimitBp === null || discountBp <= roleLimitBp
}
