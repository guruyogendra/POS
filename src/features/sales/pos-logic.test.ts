import { describe, expect, it } from 'vitest'

import type { CatalogItem } from '@/data/models'

import { allowedLocationTypes, applicableBulkRule, channelStock, evaluateCart, toSaleDraft, type CartLine, type PosContext } from './pos-logic'

// Synthetic catalogue items and a test GST rate input — not real data.
const fabric: CatalogItem = {
  variantId: 'v1', productId: 'p1', sku: 'T-FAB', barcode: null, productCode: 'TF', productName: 'Test Fabric', categoryId: 'c1', categoryName: 'Cotton',
  uom: 'meter', hsnCode: '0000', gstRatePercent: 5, fabricCount: null, colour: null, width: null, design: null, quality: null,
  retailPrice: 250, retailMinPrice: 220, wholesalePrice: 210, wholesaleMinPrice: 195, isActive: true, stockQuantity: 100, rollCount: 1,
  brandId: null, brandName: null, size: null, fabric: null, dimension: null, length: null, gsm: null, retailQuantity: 100, warehouseQuantity: 0,
}
const towel: CatalogItem = { ...fabric, variantId: 'v2', productId: 'p2', sku: 'T-TWL', productName: 'Test Towel', uom: 'piece', retailPrice: 180, retailMinPrice: null, wholesalePrice: null, wholesaleMinPrice: null }

const line = (item: CatalogItem, o: Partial<CartLine> = {}): CartLine => ({
  key: item.variantId, item, quantity: '1', negotiatedPrice: '', discountPercent: '', discountAmount: '',
  rollId: item.uom === 'meter' ? 'r1' : null, rollCode: 'R1', warehouseId: 'w1', available: 100,
  // In the UI, typing a discount marks the line as manually discounted.
  discountTouched: Boolean(o.discountPercent),
  ...o,
})

const ctx: PosContext = {
  channel: 'retail', sellerStateCode: '29', placeOfSupplyStateCode: null, pricesIncludeTax: false, roundOffToRupee: true,
  billDiscount: '', bulkRules: [], roleDiscountLimitPercent: null, canNegotiate: true, canApproveBelowMinimum: false,
}

describe('POS cart evaluation', () => {
  it('prices meters and pieces at the retail tier with intra-state GST', () => {
    const r = evaluateCart([line(fabric, { quantity: '12.5' }), line(towel, { quantity: '3' })], ctx)
    expect(r.canSubmit).toBe(true)
    expect(r.supplyType).toBe('intra_state')
    // 12.5 × 250 = 3125 ; 3 × 180 = 540 ; taxable 3665 ; 5% → 183.25 (91.63 + 91.63 rounded per line)
    expect(r.invoice?.totals.taxablePaise).toBe(366_500)
    expect(r.invoice?.totals.cgstPaise).toBe(r.invoice?.totals.sgstPaise)
    expect(r.invoice?.totals.grandTotalPaise).toBe(384_800)
  })

  it('uses wholesale prices and IGST for an out-of-state place of supply', () => {
    const r = evaluateCart([line(fabric, { quantity: '10' })], { ...ctx, channel: 'wholesale', placeOfSupplyStateCode: '33' })
    expect(r.lines[0]?.unitPrice).toBe(210)
    expect(r.supplyType).toBe('inter_state')
    expect(r.invoice?.totals.igstPaise).toBe(10_500)
  })

  it('blocks items without a price for the tier', () => {
    const r = evaluateCart([line(towel)], { ...ctx, channel: 'wholesale' })
    expect(r.canSubmit).toBe(false)
    expect(r.lines[0]?.errors.join()).toMatch(/No wholesale price/)
  })

  it('blocks overselling the selected roll and fractional pieces', () => {
    expect(evaluateCart([line(fabric, { quantity: '100.5', available: 100 })], ctx).lines[0]?.errors.join()).toMatch(/Only 100 m/)
    expect(evaluateCart([line(towel, { quantity: '1.5' })], ctx).lines[0]?.errors.join()).toMatch(/whole/)
    expect(evaluateCart([line(fabric, { rollId: null })], ctx).lines[0]?.errors.join()).toMatch(/roll/)
  })

  it('handles negotiated prices against the minimum price', () => {
    expect(evaluateCart([line(fabric, { negotiatedPrice: '230' })], ctx).canSubmit).toBe(true)
    const below = evaluateCart([line(fabric, { negotiatedPrice: '200' })], ctx)
    expect(below.lines[0]?.errors.join()).toMatch(/minimum/)
    const approved = evaluateCart([line(fabric, { negotiatedPrice: '200' })], { ...ctx, canApproveBelowMinimum: true })
    expect(approved.canSubmit).toBe(true)
    expect(approved.lines[0]?.warnings.join()).toMatch(/approving/)
    expect(evaluateCart([line(fabric, { negotiatedPrice: '230' })], { ...ctx, canNegotiate: false }).canSubmit).toBe(false)
  })

  it('applies a bill discount and enforces role discount limits', () => {
    const r = evaluateCart([line(fabric, { quantity: '10', discountPercent: '4' })], { ...ctx, billDiscount: '50', roleDiscountLimitPercent: 5 })
    // list 2500; 4% = 100; bill 50 → effective 6% > 5% limit
    expect(r.canSubmit).toBe(false)
    expect(r.lines[0]?.errors.join()).toMatch(/exceeds your limit/)
    expect(evaluateCart([line(fabric, { quantity: '10', discountPercent: '4' })], { ...ctx, roleDiscountLimitPercent: 5 }).canSubmit).toBe(true)
  })

  it('suggests scoped bulk discount rules', () => {
    const rules = [
      { id: 'a', name: 'Cotton 50m+', tier: null, categoryId: 'c1', productId: null, minQuantity: 50, discountPercent: 3, isActive: true },
      { id: 'b', name: 'Other cat', tier: null, categoryId: 'zz', productId: null, minQuantity: 1, discountPercent: 9, isActive: true },
    ]
    expect(applicableBulkRule(rules, fabric, 'retail', 50_000)?.id).toBe('a')
    expect(applicableBulkRule(rules, fabric, 'retail', 49_999)).toBeNull()
  })

  it('applies bulk discounts automatically unless the cashier typed a discount', () => {
    const rules = [{ id: 'a', name: '50m+', tier: null, categoryId: null, productId: null, minQuantity: 50, discountPercent: 3, isActive: true }]
    const auto = evaluateCart([line(fabric, { quantity: '50' })], { ...ctx, bulkRules: rules })
    expect(auto.lines[0]?.effectiveDiscountPercent).toBe('3')
    expect(auto.invoice?.totals.discountPaise).toBe(37_500) // 3% of 12,500
    const manual = evaluateCart([line(fabric, { quantity: '50', discountPercent: '1', discountTouched: true })], { ...ctx, bulkRules: rules })
    expect(manual.invoice?.totals.discountPaise).toBe(12_500)
    const draft = toSaleDraft([line(fabric, { quantity: '50' })], ctx, { customerId: null, customerName: null }, false, '', auto)
    expect(draft.lines[0]?.discountPercent).toBe(3)
  })

  it('selects stock locations and stock figures by channel', () => {
    expect(allowedLocationTypes('retail', false)).toEqual(['retail'])
    expect(allowedLocationTypes('wholesale', false)).toEqual(['warehouse'])
    expect(allowedLocationTypes('wholesale', true)).toEqual(['retail', 'warehouse'])
    const item = { ...towel, stockQuantity: 30, retailQuantity: 10, warehouseQuantity: 20 }
    expect(channelStock(item, 'retail', false)).toBe(10)
    expect(channelStock(item, 'wholesale', false)).toBe(20)
    expect(channelStock(item, 'wholesale', true)).toBe(30)
  })

  it('uses the retail or wholesale list price by channel', () => {
    expect(evaluateCart([line(fabric)], ctx).lines[0]?.unitPrice).toBe(250)
    expect(evaluateCart([line(fabric)], { ...ctx, channel: 'wholesale' }).lines[0]?.unitPrice).toBe(210)
  })

  it('requires a seller state code and at least one line', () => {
    expect(evaluateCart([], ctx).errors).toContain('Add at least one item')
    expect(evaluateCart([line(fabric)], { ...ctx, sellerStateCode: null }).canSubmit).toBe(false)
  })

  it('builds the server payload', () => {
    const d = toSaleDraft([line(fabric, { quantity: '12.5', discountPercent: '10' }), line(towel, { quantity: '2' })], { ...ctx, billDiscount: '100' }, { customerId: null, customerName: 'Walk-in' }, false, ' note ')
    expect(d).toMatchObject({ channel: 'retail', billDiscount: 100, notes: 'note' })
    expect(d.lines[0]).toMatchObject({ variantId: 'v1', rollId: 'r1', quantity: 12.5, discountPercent: 10, negotiatedPrice: null })
    expect(d.lines[1]).toMatchObject({ rollId: null, quantity: 2 })
  })
})
