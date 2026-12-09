import { describe, expect, it } from 'vitest'

import { computeGstExclusive, computeGstInclusive, gstinCheckChar, isValidGstin } from './gst'
import { determineTaxTreatment, type TaxTreatmentInput } from './gst-treatment'
import { computeInvoice, type InvoiceLineInput } from './invoice'
import { percentToBp, rupeesToPaise } from './money'
import { toMilli } from './quantity'

// Rates below are test inputs only — the application never hard-codes a GST rate.
const gstin = (body: string) => body + gstinCheckChar(body)
const SELLER = gstin('29ABCDE1234F1Z')
const BUYER_KA = gstin('29PQRST6789K1Z')
const BUYER_TN = gstin('33LMNOP4321Q1Z')

describe('GST-inclusive (retail) prices: the customer pays the shelf price', () => {
  it.each([
    // price, rate %, taxable, cgst, sgst
    [400, 5, '380.95', '9.53', '9.52'],
    [400, 12, '357.14', '21.43', '21.43'],
    [400, 18, '338.98', '30.51', '30.51'],
    [450, 5, '428.57', '10.72', '10.71'],
  ])('₹%s at %s%% → taxable ₹%s, CGST ₹%s, SGST ₹%s, total unchanged', (price, rate, taxable, cgst, sgst) => {
    const r = computeGstInclusive(rupeesToPaise(price), percentToBp(rate), 'intra_state')
    expect(r.taxablePaise).toBe(rupeesToPaise(taxable))
    expect(r.cgstPaise).toBe(rupeesToPaise(cgst))
    expect(r.sgstPaise).toBe(rupeesToPaise(sgst))
    expect(r.taxablePaise + r.taxPaise).toBe(rupeesToPaise(price)) // GST is embedded, never added again
    expect(r.taxPaise).toBeGreaterThan(0) // embedded GST is not treated as zero
  })

  it('puts the whole embedded tax into IGST for inter-state supply', () => {
    const r = computeGstInclusive(rupeesToPaise(400), percentToBp(18), 'inter_state')
    expect(r).toEqual({ taxablePaise: 33898, cgstPaise: 0, sgstPaise: 0, igstPaise: 6102, taxPaise: 6102 })
  })

  it('always reconciles to the inclusive amount for awkward prices', () => {
    for (let p = 1; p <= 50_000; p += 997) {
      for (const rate of [5, 12, 18, 28]) {
        const r = computeGstInclusive(p, percentToBp(rate), 'intra_state')
        expect(r.taxablePaise + r.cgstPaise + r.sgstPaise).toBe(p)
        expect(Math.abs(r.cgstPaise - r.sgstPaise)).toBeLessThanOrEqual(1)
      }
    }
  })
})

describe('GST-exclusive (wholesale) prices: GST is added on top', () => {
  it.each([
    [400, 5, '10.00', '420.00'],
    [400, 12, '24.00', '448.00'],
    [400, 18, '36.00', '472.00'],
  ])('₹%s at %s%% → CGST = SGST = ₹%s, total ₹%s', (price, rate, half, total) => {
    const r = computeGstExclusive(rupeesToPaise(price), percentToBp(rate), 'intra_state')
    expect(r.taxablePaise).toBe(rupeesToPaise(price))
    expect(r.cgstPaise).toBe(rupeesToPaise(half))
    expect(r.sgstPaise).toBe(rupeesToPaise(half))
    expect(r.taxablePaise + r.taxPaise).toBe(rupeesToPaise(total))
  })

  it('charges IGST at the full rate for inter-state supply', () => {
    const r = computeGstExclusive(rupeesToPaise(400), percentToBp(5), 'inter_state')
    expect(r).toEqual({ taxablePaise: 40000, cgstPaise: 0, sgstPaise: 0, igstPaise: 2000, taxPaise: 2000 })
  })
})

describe('invoices: discounts and reconciliation', () => {
  const line = (price: number, rate: number, extra: Partial<InvoiceLineInput> = {}): InvoiceLineInput => ({
    key: String(Math.random()), description: 'test', hsnCode: '9999', uom: 'piece', quantityMilli: toMilli(1),
    unitPricePaise: rupeesToPaise(price), listPricePaise: rupeesToPaise(price), priceSource: 'retail',
    gstRateBp: percentToBp(rate), ...extra,
  })

  it('retail: a discount reduces the inclusive amount; payable equals price minus discount', () => {
    const inv = computeInvoice({
      lines: [line(450, 5, { discountPercentBp: percentToBp(10) }), line(400, 12)],
      supplyType: 'intra_state', pricesIncludeTax: true, billDiscountPaise: rupeesToPaise(5), roundOffToRupee: true,
    })
    expect(inv.totals.grandTotalPaise).toBe(rupeesToPaise(450 - 45 + 400 - 5))
    expect(inv.totals.taxablePaise + inv.totals.taxPaise + inv.totals.roundOffPaise).toBe(inv.totals.grandTotalPaise)
  })

  it('wholesale: discount comes off the taxable value before GST', () => {
    const inv = computeInvoice({
      lines: [line(400, 5, { quantityMilli: toMilli(10), discountAmountPaise: rupeesToPaise(200) })],
      supplyType: 'intra_state', pricesIncludeTax: false, roundOffToRupee: true,
    })
    expect(inv.totals.taxablePaise).toBe(rupeesToPaise(3800))
    expect(inv.totals.taxPaise).toBe(rupeesToPaise(190))
    expect(inv.totals.grandTotalPaise).toBe(rupeesToPaise(3990))
  })

  it('rounds the grand total to the rupee and records the round-off', () => {
    const inv = computeInvoice({ lines: [line(333.33, 5)], supplyType: 'intra_state', pricesIncludeTax: false, roundOffToRupee: true })
    // 333.33 + CGST 8.33 + SGST 8.33 = 349.99 → 350.00 with +0.01 round-off
    expect(inv.totals.totalBeforeRoundOffPaise).toBe(34999)
    expect(inv.totals.grandTotalPaise).toBe(35000)
    expect(inv.totals.roundOffPaise).toBe(1)
  })
})

describe('tax treatment (what the bill needs before it can be finalised)', () => {
  const base: TaxTreatmentInput = {
    channel: 'retail',
    seller: { gstin: SELLER, stateCode: '29' },
    pricesIncludeTax: true,
    customer: null,
    lines: [{ label: 'Item', gstRatePercent: 5, hsnCode: '6302' }],
  }

  it('retail walk-in: shop state is the place of supply, CGST + SGST, Tax Invoice', () => {
    expect(determineTaxTreatment(base)).toMatchObject({
      blockers: [], reviewReasons: [], invoiceKind: 'b2c', supplyType: 'intra_state', placeOfSupplyStateCode: '29', documentTitle: 'Tax Invoice',
    })
  })

  it('retail with an explicit other-state place of supply: IGST and flagged for review', () => {
    expect(determineTaxTreatment({ ...base, placeOfSupplyStateCode: '33' })).toMatchObject({
      blockers: [], supplyType: 'inter_state', reviewReasons: ['retail_place_of_supply_differs'],
    })
  })

  it('wholesale B2B in the same state: CGST + SGST; other state: IGST (from the GSTIN state)', () => {
    const w = { ...base, channel: 'wholesale' as const, pricesIncludeTax: false }
    expect(determineTaxTreatment({ ...w, customer: { selected: true, gstin: BUYER_KA, stateCode: null } })).toMatchObject({
      blockers: [], invoiceKind: 'b2b', supplyType: 'intra_state',
    })
    expect(determineTaxTreatment({ ...w, customer: { selected: true, gstin: BUYER_TN, stateCode: null } })).toMatchObject({
      blockers: [], invoiceKind: 'b2b', supplyType: 'inter_state', placeOfSupplyStateCode: '33',
    })
  })

  it('stops when wholesale customer or place of supply is missing', () => {
    const w = { ...base, channel: 'wholesale' as const }
    expect(determineTaxTreatment(w).blockers).toContain('Select the wholesale customer (name, state and billing address are needed).')
    const t = determineTaxTreatment({ ...w, customer: { selected: true, gstin: null, stateCode: null } })
    expect(t.blockers).toEqual(["Place of supply is missing: set the customer's state or choose the place of supply."])
    expect(t.supplyType).toBeNull()
  })

  it('rejects an invalid GSTIN and needs the business GSTIN and HSN for B2B', () => {
    const bad = BUYER_KA.slice(0, 14) + (BUYER_KA[14] === 'A' ? 'B' : 'A')
    expect(isValidGstin(bad)).toBe(false)
    const t = determineTaxTreatment({
      ...base, channel: 'wholesale', seller: { gstin: null, stateCode: '29' },
      customer: { selected: true, gstin: bad, stateCode: '29' }, lines: [{ label: 'Item', gstRatePercent: 5, hsnCode: null }],
    })
    expect(t.blockers).toEqual([
      `Customer GSTIN ${bad} fails the format/checksum check.`,
      'Business GSTIN is not set in Settings: a B2B tax invoice cannot be issued.',
    ])
    expect(t.lineBlockers).toEqual([['HSN code is required on a B2B tax invoice (Products → Edit).']])
  })

  it('never assumes a GST rate and never calls an incomplete bill a Tax Invoice', () => {
    const t = determineTaxTreatment({ ...base, seller: { gstin: null, stateCode: '29' }, lines: [{ label: 'Item', gstRatePercent: null, hsnCode: null }] })
    expect(t.blockers).toEqual([])
    expect(t.lineBlockers).toEqual([['No GST rate is configured for this product (Products → Edit).']])
    expect(t.reviewReasons).toEqual(['seller_gstin_missing'])
    expect(t.documentTitle).toBe('Invoice')
    expect(determineTaxTreatment({ ...base, seller: { gstin: SELLER, stateCode: null } }).blockers).toContain('Set the business state code in Settings (needed for GST).')
  })
})
