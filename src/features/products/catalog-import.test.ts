import { describe, expect, it } from 'vitest'

import type { ProductDetail, ProductInput } from '@/data/models'

import { analyzeImport, buildImportPlan, IMPORT_COLUMNS, parseMoney, parsePriceStatus, parseUnit, type ImportContext } from './catalog-import'
import { parseCsv } from './csv'
import { runImport, type ImportApi } from './import-runner'

// Synthetic test data — NOT real business prices.
const HEADER = IMPORT_COLUMNS.map((c) => c.header)

function csvRow(values: Partial<Record<string, string>>): string[] {
  return HEADER.map((h) => values[h] ?? '')
}

const baseCtx = (over: Partial<ImportContext> = {}): ImportContext => ({
  categories: [
    { id: 'cat-vests', name: 'Vests' },
    { id: 'cat-dhoti', name: 'Dhotis' },
  ],
  brands: [{ id: 'br-ramraj', name: 'Ramraj' }],
  attributes: [
    { id: 'sz-s', attribute: 'size', value: 'S' },
    { id: 'sz-m', attribute: 'size', value: 'M' },
    { id: 'col-white', attribute: 'colour', value: 'White' },
  ],
  units: [
    { id: 'u-m', kind: 'meter' },
    { id: 'u-pc', kind: 'piece' },
  ],
  hsnCodes: [{ id: 'hsn-1', code: '6109', defaultTaxRateId: 'tax-5' }],
  existingVariants: [
    {
      variantId: 'v-existing',
      productId: 'p-existing',
      productCode: '5045000',
      productName: 'Test 2 in 1',
      sku: 'EX-1',
      barcode: null,
      uom: 'piece',
      retailPrice: 500,
      wholesalePrice: 450,
    },
  ],
  canManageCatalog: true,
  canManagePricing: true,
  ...over,
})

const newVestRow = (over: Partial<Record<string, string>> = {}) =>
  csvRow({
    'Product Name': 'Test Vest',
    'Product Code': 'VST-1',
    Category: 'Vests',
    Brand: 'Ramraj',
    'Unit (meter|piece)': 'piece',
    SKU: 'VST-1-S',
    Size: 'S',
    Colour: 'White',
    'Retail Price': '120',
    'Wholesale Price': '100',
    'Price Status': 'CONFIRMED',
    ...over,
  })

describe('field parsers', () => {
  it('parses money', () => {
    expect(parseMoney('')).toBeNull()
    expect(parseMoney('₹1,250.50')).toBe(1250.5)
    expect(parseMoney('1,00,000')).toBe(100000)
    expect(parseMoney('12.345')).toBeNaN()
    expect(parseMoney('-5')).toBeNaN()
    expect(parseMoney('abc')).toBeNaN()
  })
  it('parses unit and price status', () => {
    expect(parseUnit('Meter')).toBe('meter')
    expect(parseUnit('pcs')).toBe('piece')
    expect(parseUnit('kg')).toBeNull()
    expect(parsePriceStatus('confirmed')).toBe('CONFIRMED')
    expect(parsePriceStatus('Needs owner confirmation')).toBe('NEEDS_OWNER_CONFIRMATION')
    expect(parsePriceStatus('maybe')).toBeNull()
  })
})

describe('analyzeImport', () => {
  it('reports missing required columns', () => {
    const a = analyzeImport([['Product Name', 'SKU']], baseCtx())
    expect(a.fileErrors[0]).toMatch(/Product Code/)
    expect(a.rows).toEqual([])
  })

  it('accepts a valid new product row and ignores blank rows', () => {
    const a = analyzeImport([HEADER, newVestRow(), HEADER.map(() => '')], baseCtx())
    expect(a.fileErrors).toEqual([])
    expect(a.rows).toHaveLength(1)
    const r = a.rows[0]!
    expect(r.errors).toEqual([])
    expect(r.line).toBe(2)
    expect(r.prices.map((p) => [p.tier, p.action])).toEqual([
      ['retail', 'live'],
      ['wholesale', 'live'],
    ])
  })

  it('validates required fields, unknown category, unit, price format and status', () => {
    const a = analyzeImport(
      [
        HEADER,
        newVestRow({ 'Product Name': '', Category: 'Nope', 'Unit (meter|piece)': 'kg', 'Retail Price': '12.345', 'Price Status': 'MAYBE' }),
      ],
      baseCtx(),
    )
    const errors = a.rows[0]!.errors.join('\n')
    expect(errors).toMatch(/Product Name is required/)
    expect(errors).toMatch(/Unknown category "Nope"/)
    expect(errors).toMatch(/Unit must be meter or piece/)
    expect(errors).toMatch(/Retail Price must be an amount/)
    expect(errors).toMatch(/Price Status must be CONFIRMED or NEEDS_OWNER_CONFIRMATION/)
  })

  it('requires a price status when a price is given', () => {
    const a = analyzeImport([HEADER, newVestRow({ 'Price Status': '' })], baseCtx())
    expect(a.rows[0]!.errors.join()).toMatch(/Price Status is required/)
  })

  it('flags every occurrence of a duplicate SKU in the file', () => {
    const a = analyzeImport([HEADER, newVestRow(), newVestRow({ Size: 'M' })], baseCtx())
    expect(a.rows.every((r) => r.errors.some((e) => /more than once/.test(e)))).toBe(true)
  })

  it('marks unknown brands and attribute values as "will be created"', () => {
    const a = analyzeImport([HEADER, newVestRow({ Brand: 'NewBrand', Size: 'XL', Fabric: 'Modal' })], baseCtx())
    const r = a.rows[0]!
    expect(r.errors).toEqual([])
    expect(r.info).toEqual(expect.arrayContaining(['Brand "NewBrand" will be created', 'Size "XL" will be created', 'Fabric "Modal" will be created']))
  })

  it('treats unknown brands/values as errors without catalog.manage', () => {
    const a = analyzeImport([HEADER, newVestRow({ Brand: 'NewBrand', Size: 'XL' })], baseCtx({ canManageCatalog: false }))
    expect(a.rows[0]!.errors.join()).toMatch(/Unknown brand/)
    expect(a.rows[0]!.errors.join()).toMatch(/Unknown size/)
  })

  it('recognises an existing SKU as an update and compares with the live price', () => {
    const row = newVestRow({ 'Product Code': '5045000', 'Product Name': 'Test 2 in 1', Category: 'Dhotis', SKU: 'EX-1', 'Retail Price': '500', 'Wholesale Price': '460' })
    const a = analyzeImport([HEADER, row], baseCtx())
    const r = a.rows[0]!
    expect(r.errors).toEqual([])
    expect(r.existingVariantId).toBe('v-existing')
    expect(r.info.join()).toMatch(/update existing variant/)
    expect(r.prices).toEqual([
      { tier: 'retail', price: 500, current: 500, action: 'unchanged' },
      { tier: 'wholesale', price: 460, current: 450, action: 'live' },
    ])
  })

  it('rejects an SKU that belongs to another product', () => {
    const a = analyzeImport([HEADER, newVestRow({ SKU: 'EX-1' })], baseCtx())
    expect(a.rows[0]!.errors.join()).toMatch(/already belongs to product 5045000/)
  })

  it('flags conflicting product details within the same product code', () => {
    const a = analyzeImport([HEADER, newVestRow(), newVestRow({ SKU: 'VST-1-M', Size: 'M', Category: 'Dhotis' })], baseCtx())
    expect(a.rows[0]!.errors).toEqual([])
    expect(a.rows[1]!.errors.join()).toMatch(/Category differs from line 2/)
  })

  it('NEEDS_OWNER_CONFIRMATION always becomes a suggestion', () => {
    const a = analyzeImport([HEADER, newVestRow({ 'Price Status': 'NEEDS_OWNER_CONFIRMATION' })], baseCtx())
    expect(a.rows[0]!.prices.map((p) => p.action)).toEqual(['suggest', 'suggest'])
  })

  it('CONFIRMED without pricing.manage becomes a suggestion and purchase cost is ignored', () => {
    const a = analyzeImport([HEADER, newVestRow({ 'Purchase Cost': '80' })], baseCtx({ canManagePricing: false }))
    const r = a.rows[0]!
    expect(r.prices.map((p) => p.action)).toEqual(['suggest', 'suggest'])
    expect(r.purchaseCost).toBeNull()
    expect(r.warnings.join()).toMatch(/Purchase Cost ignored/)
  })

  it('shows opening quantities but flags them as not imported', () => {
    const a = analyzeImport([HEADER, newVestRow({ 'Warehouse Opening Quantity': '10', 'Retail Opening Quantity': 'abc' })], baseCtx())
    expect(a.hasOpeningQuantities).toBe(true)
    expect(a.rows[0]!.warnings.join()).toMatch(/not a valid quantity/)
  })

  it('reads a real CSV text with BOM and quoted fields', () => {
    const text = '﻿' + HEADER.join(',') + '\r\n"Test Vest, white",VST-1,Vests,Ramraj,piece,VST-1-S,,S,White,,,,,,,,,120,100,CONFIRMED,,,"note, with comma"\r\n'
    const a = analyzeImport(parseCsv(text), baseCtx())
    expect(a.rows[0]!.errors).toEqual([])
    expect(a.rows[0]!.values.productName).toBe('Test Vest, white')
    expect(a.rows[0]!.values.notes).toBe('note, with comma')
  })
})

describe('buildImportPlan', () => {
  it('groups rows by product code and lists brands/attributes to create', () => {
    const a = analyzeImport(
      [HEADER, newVestRow({ Brand: 'NewBrand', Size: 'XL' }), newVestRow({ Brand: 'NewBrand', SKU: 'VST-1-M', Size: 'M' }), newVestRow({ SKU: '' })],
      baseCtx(),
    )
    const plan = buildImportPlan(a, baseCtx())
    expect(plan.products).toHaveLength(1)
    expect(plan.products[0]!.variants.map((v) => v.sku)).toEqual(['VST-1-S', 'VST-1-M'])
    expect(plan.brandsToCreate).toEqual([{ name: 'NewBrand', categoryIds: ['cat-vests'] }])
    expect(plan.attributesToCreate).toEqual([{ attribute: 'size', value: 'XL', categoryIds: ['cat-vests'] }])
    expect(plan.skipped).toHaveLength(1)
    expect(plan.skipped[0]!.line).toBe(4)
  })

  it('leaves existing variants untouched when nothing changes and keeps suggestions separate', () => {
    const row = newVestRow({ 'Product Code': '5045000', Category: 'Dhotis', SKU: 'EX-1', 'Retail Price': '999', 'Wholesale Price': '450', 'Price Status': 'NEEDS_OWNER_CONFIRMATION' })
    const plan = buildImportPlan(analyzeImport([HEADER, row], baseCtx()), baseCtx())
    const p = plan.products[0]!
    expect(p.variants).toEqual([])
    expect(p.unchangedLines).toEqual([2])
    expect(p.suggestions).toEqual([{ line: 2, sku: 'EX-1', tier: 'retail', price: 999, notes: null }])
  })
})

// ---------------------------------------------------------------------------
// Runner with a fake API
// ---------------------------------------------------------------------------
function fakeApi(existing: ProductDetail) {
  const saved: ProductInput[] = []
  const suggestions: { variantId: string; tier: string; price: number; source?: string }[] = []
  const products = new Map<string, ProductDetail>([[existing.id, existing]])
  const api: ImportApi = {
    brands: { save: async () => 'br-new' },
    attributeScopes: { set: async () => undefined },
    catalog: {
      saveAttribute: async () => undefined,
      listAttributes: async () => [
        { id: 'sz-s', attribute: 'size', value: 'S', sortOrder: 0, isActive: true },
        { id: 'col-white', attribute: 'colour', value: 'White', sortOrder: 0, isActive: true },
      ],
      getProduct: async (id) => {
        const p = products.get(id)
        if (!p) throw new Error('not found')
        return p
      },
      saveProduct: async (input) => {
        saved.push(input)
        const id = input.id ?? 'p-new'
        const prev = products.get(id)
        const variants = input.variants.map((v, i) => ({ ...v, id: v.id ?? `${id}-v${i}` }))
        products.set(id, { ...(prev ?? { ...input, id }), variants: [...(prev?.variants.filter((pv) => !variants.some((n) => n.id === pv.id)) ?? []), ...variants] })
        return id
      },
    },
    priceSuggestions: {
      suggest: async (items) => {
        suggestions.push(...items)
        return items.length
      },
    },
  }
  return { api, saved, suggestions }
}

const existingProduct: ProductDetail = {
  id: 'p-existing',
  code: '5045000',
  name: 'Test 2 in 1',
  description: 'kept',
  categoryId: 'cat-dhoti',
  brandId: 'br-ramraj',
  unitId: 'u-pc',
  hsnCodeId: null,
  taxRateId: 'tax-5',
  isActive: true,
  variants: [
    {
      id: 'v-existing',
      sku: 'EX-1',
      barcode: 'BAR-0001',
      fabricCountId: null,
      colourId: 'col-white',
      widthId: null,
      designId: null,
      qualityId: null,
      sizeId: null,
      fabricId: null,
      dimensionId: null,
      lengthId: null,
      gsmId: null,
      isActive: true,
      purchaseCost: 300,
      retailPrice: 500,
      retailMinPrice: 480,
      wholesalePrice: 450,
      wholesaleMinPrice: 400,
    },
  ],
}

const runCtx = { organizationId: 'org', brands: baseCtx().brands, units: baseCtx().units, hsnCodes: baseCtx().hsnCodes, canViewCosts: true }

describe('runImport', () => {
  it('NEEDS_OWNER_CONFIRMATION on an existing SKU never calls save_product and creates suggestions only', async () => {
    const row = newVestRow({ 'Product Code': '5045000', Category: 'Dhotis', SKU: 'EX-1', 'Retail Price': '999', 'Wholesale Price': '888', 'Price Status': 'NEEDS_OWNER_CONFIRMATION' })
    const plan = buildImportPlan(analyzeImport([HEADER, row], baseCtx()), baseCtx())
    const { api, saved, suggestions } = fakeApi(existingProduct)
    const summary = await runImport(api, plan, runCtx)
    expect(saved).toEqual([])
    expect(suggestions.map((s) => [s.variantId, s.tier, s.price, s.source])).toEqual([
      ['v-existing', 'retail', 999, 'CSV import'],
      ['v-existing', 'wholesale', 888, 'CSV import'],
    ])
    expect(summary.livePricesSet).toBe(0)
    expect(summary.suggestionsCreated).toBe(2)
  })

  it('CONFIRMED with pricing.manage changes only that tier and keeps product details, attributes and the other price', async () => {
    const row = newVestRow({ 'Product Code': '5045000', 'Product Name': 'Renamed', Category: 'Dhotis', SKU: 'EX-1', 'Retail Price': '', 'Wholesale Price': '470' })
    const plan = buildImportPlan(analyzeImport([HEADER, row], baseCtx()), baseCtx())
    const { api, saved } = fakeApi(existingProduct)
    const summary = await runImport(api, plan, runCtx)
    expect(saved).toHaveLength(1)
    const input = saved[0]!
    expect(input.name).toBe('Test 2 in 1')
    expect(input.brandId).toBe('br-ramraj')
    expect(input.description).toBe('kept')
    expect(input.variants).toHaveLength(1)
    const v = input.variants[0]!
    expect(v.id).toBe('v-existing')
    expect(v.colourId).toBe('col-white')
    expect(v.barcode).toBe('BAR-0001')
    expect(v.retailPrice).toBe(500)
    expect(v.retailMinPrice).toBe(480)
    expect(v.wholesalePrice).toBe(470)
    expect(v.wholesaleMinPrice).toBe(400)
    expect(v.purchaseCost).toBeUndefined()
    expect(summary.livePricesSet).toBe(1)
  })

  it('new product without pricing.manage: no live prices, no cost, suggestions for CONFIRMED rows', async () => {
    const ctx = baseCtx({ canManagePricing: false })
    const plan = buildImportPlan(analyzeImport([HEADER, newVestRow({ 'Purchase Cost': '80', HSN: '6109' })], ctx), ctx)
    const { api, saved, suggestions } = fakeApi(existingProduct)
    const summary = await runImport(api, plan, runCtx)
    const v = saved[0]!.variants[0]!
    expect(v.retailPrice).toBeNull()
    expect(v.wholesalePrice).toBeNull()
    expect(v.purchaseCost).toBeUndefined()
    expect(v.sizeId).toBe('sz-s')
    expect(v.colourId).toBe('col-white')
    expect(saved[0]!.taxRateId).toBe('tax-5')
    expect(suggestions).toHaveLength(2)
    expect(summary).toMatchObject({ productsCreated: 1, variantsCreated: 1, livePricesSet: 0, suggestionsCreated: 2 })
  })

  it('records a failure per product and continues', async () => {
    const plan = buildImportPlan(analyzeImport([HEADER, newVestRow()], baseCtx()), baseCtx())
    const { api } = fakeApi(existingProduct)
    api.catalog.saveProduct = async () => {
      throw new Error('boom')
    }
    const summary = await runImport(api, plan, runCtx)
    expect(summary.failures).toEqual([{ productCode: 'VST-1', lines: [2], message: 'boom' }])
    expect(summary.productsCreated).toBe(0)
  })
})
