import { assertInteger, mulDivRound } from './decimal'
import { DomainError, assert } from './errors'
import type { BasisPoints, Paise } from './money'

/**
 * GST helpers. Rates are always supplied by configuration (never hard-coded here).
 * Intra-state supply → CGST + SGST (each half the rate). Inter-state → IGST (full rate).
 */
export type SupplyType = 'intra_state' | 'inter_state'

export interface GstBreakup {
  taxablePaise: Paise
  cgstPaise: Paise
  sgstPaise: Paise
  igstPaise: Paise
  taxPaise: Paise
}

export function determineSupplyType(sellerStateCode: string, placeOfSupplyStateCode: string): SupplyType {
  assert(/^\d{2}$/.test(sellerStateCode), 'INVALID_STATE_CODE', 'Seller state code must be 2 digits')
  assert(/^\d{2}$/.test(placeOfSupplyStateCode), 'INVALID_STATE_CODE', 'Place of supply state code must be 2 digits')
  return sellerStateCode === placeOfSupplyStateCode ? 'intra_state' : 'inter_state'
}

function assertRate(rateBp: BasisPoints): void {
  assertInteger(rateBp, 'gstRate')
  assert(rateBp >= 0 && rateBp <= 10_000, 'INVALID_TAX_RATE', 'GST rate must be between 0% and 100%')
}

/** Tax on a tax-exclusive taxable value. Each component is rounded to the paisa. */
export function computeGstExclusive(taxablePaise: Paise, rateBp: BasisPoints, supplyType: SupplyType): GstBreakup {
  assertInteger(taxablePaise, 'taxable')
  assertRate(rateBp)
  if (supplyType === 'inter_state') {
    const igst = mulDivRound(taxablePaise, rateBp, 10_000)
    return { taxablePaise, cgstPaise: 0, sgstPaise: 0, igstPaise: igst, taxPaise: igst }
  }
  // Half rate each; rateBp/2 may be fractional (e.g. odd bp) so divide by 20_000.
  const half = mulDivRound(taxablePaise, rateBp, 20_000)
  return { taxablePaise, cgstPaise: half, sgstPaise: half, igstPaise: 0, taxPaise: half * 2 }
}

/**
 * Splits a tax-INCLUSIVE amount into taxable value + tax such that
 * taxable + tax === inclusive exactly.
 */
export function computeGstInclusive(inclusivePaise: Paise, rateBp: BasisPoints, supplyType: SupplyType): GstBreakup {
  assertInteger(inclusivePaise, 'inclusiveAmount')
  assertRate(rateBp)
  const taxablePaise = mulDivRound(inclusivePaise, 10_000, 10_000 + rateBp)
  const taxPaise = inclusivePaise - taxablePaise
  if (supplyType === 'inter_state') {
    return { taxablePaise, cgstPaise: 0, sgstPaise: 0, igstPaise: taxPaise, taxPaise }
  }
  const cgst = mulDivRound(taxPaise, 1, 2)
  return { taxablePaise, cgstPaise: cgst, sgstPaise: taxPaise - cgst, igstPaise: 0, taxPaise }
}

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/
const GSTIN_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'

/** Computes the GSTIN check character for the first 14 characters (mod-36 algorithm). */
export function gstinCheckChar(first14: string): string {
  if (first14.length !== 14) throw new DomainError('INVALID_GSTIN', 'GSTIN body must be 14 characters')
  let sum = 0
  for (let i = 0; i < 14; i++) {
    const value = GSTIN_CHARS.indexOf(first14[i]!)
    if (value < 0) throw new DomainError('INVALID_GSTIN', 'GSTIN contains invalid characters')
    const product = value * (i % 2 === 0 ? 1 : 2)
    sum += Math.floor(product / 36) + (product % 36)
  }
  return GSTIN_CHARS[(36 - (sum % 36)) % 36]!
}

/** Validates GSTIN structure and checksum. Does not verify registration with the GST portal. */
export function isValidGstin(gstin: string): boolean {
  const value = gstin.trim().toUpperCase()
  if (!GSTIN_RE.test(value)) return false
  return gstinCheckChar(value.slice(0, 14)) === value[14]
}

/** The state code embedded in a GSTIN (first two digits). */
export function stateCodeFromGstin(gstin: string): string {
  return gstin.trim().slice(0, 2)
}

export function isValidHsnCode(code: string): boolean {
  return /^(\d{4}|\d{6}|\d{8})$/.test(code.trim())
}
