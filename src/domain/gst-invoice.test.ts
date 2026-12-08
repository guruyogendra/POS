import { describe, expect, it } from 'vitest'

import {
  computeGstExclusive,
  computeGstInclusive,
  determineSupplyType,
  gstinCheckChar,
  isValidGstin,
  isValidHsnCode,
} from './gst'
import { computeInvoice, type InvoiceLineInput } from './invoice'
import { toMilli } from './quantity'

// NOTE: All GST rates below are arbitrary TEST INPUTS used to exercise the
// arithmetic. They are not statements about actual GST rates for any goods.
const RATE_A = 500 // 5.00 %
const RATE_B = 1200 // 12.00 %

describe('supply type', () => {
  it('is intra-state when seller and place of supply match', () => {
    expect(determineSupplyType('29', '29')).toBe('intra_state')
    expect(determineSupplyType('29', '33')).toBe('inter_state')
  })

  it('validates state codes', () => {
    expect(() => determineSupplyType('9', '29')).toThrow()
  })
})

describe('GST on tax-exclusive values', () => {
  it('splits CGST/SGST equally for intra-state', () => {
    expect(computeGstExclusive(100_000, RATE_A, 'intra_state')).toEqual({
      taxablePaise: 100_000,
      cgstPaise: 2500,
      sgstPaise: 2500,
      igstPaise: 0,
      taxPaise: 5000,
    })
  })

  it('charges IGST for inter-state', () => {
    expect(computeGstExclusive(100_000, RATE_A, 'inter_state').igstPaise).toBe(5000)
  })

  it('rounds each component to the paisa', () => {
    const g = computeGstExclusive(333, RATE_A, 'intra_state')
    expect(g.cgstPaise).toBe(8) // 8.325
    expect(g.taxPaise).toBe(16)
    expect(computeGstExclusive(333, RATE_A, 'inter_state').igstPaise).toBe(17) // 16.65
  })

  it('handles a zero rate and rejects invalid rates', () => {
    expect(computeGstExclusive(100_000, 0, 'intra_state').taxPaise).toBe(0)
    expect(() => computeGstExclusive(100, -1, 'intra_state')).toThrow()
    expect(() => computeGstExclusive(100, 10_001, 'intra_state')).toThrow()
  })
})

describe('GST on tax-inclusive values', () => {
  it('back-calculates the taxable value', () => {
    expect(computeGstInclusive(105_000, RATE_A, 'intra_state')).toMatchObject({ taxablePaise: 100_000, cgstPaise: 2500, sgstPaise: 2500 })
  })

  it('always sums back to the inclusive amount', () => {
    for (const amount of [1, 99, 1000, 12_345, 999_999]) {
      for (const type of ['intra_state', 'inter_state'] as const) {
        const g = computeGstInclusive(amount, RATE_B, type)
        expect(g.taxablePaise + g.cgstPaise + g.sgstPaise + g.igstPaise).toBe(amount)
      }
    }
    expect(computeGstInclusive(1000, RATE_B, 'intra_state')).toMatchObject({ taxablePaise: 893, cgstPaise: 54, sgstPaise: 53 })
  })
})

describe('GSTIN and HSN validation (format + checksum only)', () => {
  // Synthetic GSTIN built from a dummy body; not a real registration.
  const body = '29ABCDE1234F1Z'
  const synthetic = body + gstinCheckChar(body)

  it('accepts a structurally valid GSTIN with a correct check character', () => {
    expect(isValidGstin(synthetic)).toBe(true)
    expect(isValidGstin(synthetic.toLowerCase())).toBe(true)
  })

  it('rejects a wrong check character or bad structure', () => {
    const wrong = body + (synthetic.endsWith('0') ? '1' : '0')
    expect(isValidGstin(wrong)).toBe(false)
    expect(isValidGstin('12345')).toBe(false)
    expect(isValidGstin('29ABCDE1234F1X' + synthetic[14])).toBe(false) // 14th char must be Z
  })

  it('validates HSN code lengths', () => {
    expect(isValidHsnCode('5208')).toBe(true)
    expect(isValidHsnCode('520811')).toBe(true)
    expect(isValidHsnCode('52081100')).toBe(true)
    expect(isValidHsnCode('520')).toBe(false)
    expect(isValidHsnCode('52081')).toBe(false)
  })
})

function line(overrides: Partial<InvoiceLineInput>): InvoiceLineInput {
  return {
    key: 'x',
    description: 'Test item',
    hsnCode: '0000',
    uom: 'meter',
    quantityMilli: 1000,
    unitPricePaise: 10_000,
    listPricePaise: 10_000,
    priceSource: 'retail',
    gstRateBp: RATE_A,
    ...overrides,
  }
}

describe('invoice calculation', () => {
  const lines = [
    line({ key: 'l1', uom: 'meter', quantityMilli: toMilli('12.5'), unitPricePaise: 25_000, listPricePaise: 25_000, discountPercentBp: 1000 }),
    line({ key: 'l2', uom: 'piece', quantityMilli: toMilli(3), unitPricePaise: 120_000, listPricePaise: 120_000 }),
  ]

  it('computes a full intra-state invoice with line + bill discounts and round-off', () => {
    const inv = computeInvoice({ lines, supplyType: 'intra_state', pricesIncludeTax: false, billDiscountPaise: 10_000, roundOffToRupee: true })
    // line 1: 12.5 × 250 = 3125.00, −10% = 2812.50 ; line 2: 3 × 1200 = 3600.00
    expect(inv.lines.map((l) => l.grossPaise)).toEqual([312_500, 360_000])
    // bill discount ₹100 split proportionally: 43.86 / 56.14
    expect(inv.lines.map((l) => l.billDiscountSharePaise)).toEqual([4386, 5614])
    expect(inv.lines.map((l) => l.taxablePaise)).toEqual([276_864, 354_386])
    expect(inv.lines.map((l) => l.cgstPaise)).toEqual([6922, 8860])
    expect(inv.totals).toEqual({
      grossPaise: 672_500,
      discountPaise: 41_250,
      taxablePaise: 631_250,
      cgstPaise: 15_782,
      sgstPaise: 15_782,
      igstPaise: 0,
      taxPaise: 31_564,
      totalBeforeRoundOffPaise: 662_814,
      roundOffPaise: -14,
      grandTotalPaise: 662_800,
    })
  })

  it('keeps totals internally consistent', () => {
    const inv = computeInvoice({ lines, supplyType: 'inter_state', pricesIncludeTax: false, roundOffToRupee: false })
    const t = inv.totals
    expect(t.grossPaise - t.discountPaise).toBe(t.taxablePaise)
    expect(t.taxablePaise + t.taxPaise + t.roundOffPaise).toBe(t.grandTotalPaise)
    expect(t.cgstPaise + t.sgstPaise).toBe(0)
    expect(t.igstPaise).toBeGreaterThan(0)
    expect(inv.lines.reduce((s, l) => s + l.lineTotalPaise, 0)).toBe(t.totalBeforeRoundOffPaise)
  })

  it('supports tax-inclusive pricing', () => {
    const inv = computeInvoice({
      lines: [line({ quantityMilli: 1000, unitPricePaise: 105_000, listPricePaise: 105_000 })],
      supplyType: 'intra_state',
      pricesIncludeTax: true,
      roundOffToRupee: false,
    })
    expect(inv.totals).toMatchObject({ taxablePaise: 100_000, taxPaise: 5000, grandTotalPaise: 105_000 })
  })

  it('builds an HSN/rate tax summary', () => {
    const inv = computeInvoice({
      lines: [
        line({ key: 'a', hsnCode: '1111', gstRateBp: RATE_A }),
        line({ key: 'b', hsnCode: '1111', gstRateBp: RATE_A }),
        line({ key: 'c', hsnCode: '2222', gstRateBp: RATE_B }),
      ],
      supplyType: 'intra_state',
      pricesIncludeTax: false,
      roundOffToRupee: false,
    })
    expect(inv.taxSummary).toHaveLength(2)
    expect(inv.taxSummary[0]).toMatchObject({ hsnCode: '1111', taxablePaise: 20_000, cgstPaise: 500, sgstPaise: 500 })
  })

  it('rejects empty invoices and excessive bill discounts', () => {
    expect(() => computeInvoice({ lines: [], supplyType: 'intra_state', pricesIncludeTax: false, roundOffToRupee: true })).toThrow()
    expect(() =>
      computeInvoice({ lines: [line({})], supplyType: 'intra_state', pricesIncludeTax: false, billDiscountPaise: 10_001, roundOffToRupee: true }),
    ).toThrow(/exceed/)
  })
})
