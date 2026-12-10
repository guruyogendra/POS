import { describe, expect, it } from 'vitest'

import type { ProductDetail, ProductInput } from '@/data/models'

import {
  analyzeImport,
  buildImportPlan,
  DRAFT_STATUS_TEXT,
  IMPORT_COLUMNS,
  parseMoney,
  parsePriceStatus,
  parseUnit,
  summarizeAnalysis,
  TEMPLATE_HEADERS,
  type ImportContext,
} from './catalog-import'
import sampleCsv from '../../../SAMPLE_PRODUCT_CATALOGUE.csv?raw'
import templateCsv from '../../../INITIAL_PRODUCT_IMPORT_TEMPLATE.csv?raw'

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
  taxRates: [
    { id: 'tax-5', name: 'Test GST A', ratePercent: 5, isActive: true },
    { id: 'tax-12', name: 'Test GST B', ratePercent: 12, isActive: true },
  ],
  taxBasis: { retailPricesIncludeTax: true, wholesalePricesIncludeTax: false },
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
      hsnCode: null,
      gstRatePercent: 5,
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
    Unit: 'piece',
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
    expect(parsePriceStatus('Needs owner confirmation')).toBe('DRAFT')
    expect(parsePriceStatus(DRAFT_STATUS_TEXT)).toBe('DRAFT')
    expect(parsePriceStatus('draft - owner price confirmation required')).toBe('DRAFT')
    expect(parsePriceStatus('Draft')).toBe('DRAFT')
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
        newVestRow({ 'Product Name': '', Category: 'Nope', Unit: 'kg', 'Retail Price': '12.345', 'Price Status': 'MAYBE' }),
      ],
      baseCtx(),
    )
    const errors = a.rows[0]!.errors.join('\n')
    expect(errors).toMatch(/Product Name is required/)
    expect(errors).toMatch(/Unknown category "Nope"/)
    expect(errors).toMatch(/Invalid unit "kg"/)
    expect(errors).toMatch(/Invalid Retail Price/)
    expect(errors).toMatch(/Price Status must be CONFIRMED or DRAFT/)
  })

  it('requires a price status when a price is given', () => {
    const a = analyzeImport([HEADER, newVestRow({ 'Price Status': '' })], baseCtx())
    expect(a.rows[0]!.errors.join()).toMatch(/Price Status is required/)
  })

  it('flags every occurrence of a duplicate SKU in the file', () => {
    const a = analyzeImport([HEADER, newVestRow(), newVestRow({ Size: 'M' })], baseCtx())
    expect(a.rows.every((r) => r.errors.some((e) => /more than once/.test(e)))).toBe(true)
  })

  it('marks unknown attribute values as "will be created" but rejects unknown brands', () => {
    const a = analyzeImport([HEADER, newVestRow({ Size: 'XL', Fabric: 'Modal' }), newVestRow({ SKU: 'VST-1-M', Brand: 'Ramraaj' })], baseCtx())
    const r = a.rows[0]!
    expect(r.errors).toEqual([])
    expect(r.info).toEqual(expect.arrayContaining(['Size "XL" will be created', 'Fabric "Modal" will be created']))
    expect(a.rows[1]!.errors.join()).toMatch(/Unknown brand "Ramraaj"/)
  })

  it('treats unknown attribute values as errors without catalog.manage', () => {
    const a = analyzeImport([HEADER, newVestRow({ Size: 'XL' })], baseCtx({ canManageCatalog: false }))
    expect(a.rows[0]!.errors.join()).toMatch(/Unknown size/)
  })

  it('recognises an existing SKU as an update and compares with the live price', () => {
    const row = newVestRow({ 'Product Code': '5045000', 'Product Name': 'Test 2 in 1', Category: 'Dhotis', SKU: 'EX-1', 'Retail Price': '500', 'Wholesale Price': '460' })
    const a = analyzeImport([HEADER, row], baseCtx())
    const r = a.rows[0]!
    expect(r.errors).toEqual([])
    expect(r.existingVariantId).toBe('v-existing')
    expect(r.info.join()).toMatch(/Existing SKU → matched, not duplicated/)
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

  it('DRAFT always becomes a suggestion, never a live price', () => {
    const a = analyzeImport([HEADER, newVestRow({ 'Price Status': DRAFT_STATUS_TEXT })], baseCtx())
    expect(a.rows[0]!.priceStatus).toBe('DRAFT')
    expect(a.rows[0]!.prices.map((p) => p.action)).toEqual(['suggest', 'suggest'])
    expect(a.rows[0]!.warnings.join()).toMatch(/NOT a live price/)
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

  it('reads a real CSV text with BOM and quoted fields (template column order)', () => {
    const header = TEMPLATE_HEADERS.join(',')
    expect(header).toBe(
      'Product Name,Product Code,Category,Brand,Variant Label,Size,Dimension,Colour,Design,Fabric,Width,Length,GSM,Unit,SKU,Barcode,Retail Price,Wholesale Price,Tax Basis,GST Rate,HSN,Stock Location,Price Status,Notes',
    )
    const text = '﻿' + header + '\r\n"Test Vest, white",VST-1,Vests,Ramraj,Small white,S,,White,,,,,,piece,VST-1-S,,120,100,retail incl. GST / wholesale + GST,,,Retail shop,CONFIRMED,"note, with comma"\r\n'
    const a = analyzeImport(parseCsv(text), baseCtx())
    expect(a.rows[0]!.errors).toEqual([])
    expect(a.rows[0]!.values.productName).toBe('Test Vest, white')
    expect(a.rows[0]!.values.notes).toBe('note, with comma')
    expect(a.rows[0]!.values.variantLabel).toBe('Small white')
    expect(a.rows[0]!.info.join()).toMatch(/no stock is created/)
  })

  it('rejects a new product that duplicates an existing product name under another code', () => {
    const a = analyzeImport([HEADER, newVestRow({ 'Product Name': 'test  2 in 1', 'Product Code': 'NEW-CODE' })], baseCtx())
    expect(a.rows[0]!.errors.join()).toMatch(/already exists with code 5045000/)
  })

  it('rejects a barcode already used by another variant', () => {
    const ctx = baseCtx()
    ctx.existingVariants[0]!.barcode = 'BAR-0001'
    const a = analyzeImport([HEADER, newVestRow({ Barcode: 'bar-0001' })], ctx)
    expect(a.rows[0]!.errors.join()).toMatch(/barcode bar-0001 is already used by SKU EX-1/)
  })

  it('validates GST rate references and HSN format, and never guesses a missing rate', () => {
    const a = analyzeImport(
      [
        HEADER,
        newVestRow({ 'GST Rate': 'test gst b', HSN: '6109' }),
        newVestRow({ 'Product Code': 'VST-2', 'Product Name': 'Vest 2', SKU: 'VST-2-S', 'GST Rate': '5%' }),
        newVestRow({ 'Product Code': 'VST-3', 'Product Name': 'Vest 3', SKU: 'VST-3-S', HSN: '61091' }),
        newVestRow({ 'Product Code': 'VST-4', 'Product Name': 'Vest 4', SKU: 'VST-4-S' }),
        newVestRow({ 'Product Code': 'VST-5', 'Product Name': 'Vest 5', SKU: 'VST-5-S', HSN: '6109' }),
      ],
      baseCtx(),
    )
    const [named, unknown, badHsn, blank, fromHsn] = a.rows
    expect(named!.errors).toEqual([])
    expect(named!.taxRateId).toBe('tax-12')
    expect(named!.warnings.join()).toMatch(/differs from the default rate of HSN 6109/)
    expect(unknown!.errors.join()).toMatch(/Unknown GST rate "5%"/)
    expect(badHsn!.errors.join()).toMatch(/Invalid HSN "61091"/)
    expect(blank!.errors).toEqual([])
    expect(blank!.taxRateId).toBeNull()
    expect(blank!.missingGstRate).toBe(true)
    expect(blank!.missingHsn).toBe(true)
    expect(blank!.warnings.join()).toMatch(/GST rate not set/)
    expect(fromHsn!.taxRateId).toBe('tax-5')
    expect(fromHsn!.info.join()).toMatch(/taken from the HSN 6109 default/)
  })

  it('flags a tax basis that differs from the business setting, and zero prices', () => {
    const a = analyzeImport([HEADER, newVestRow({ 'Tax Basis': 'retail + GST / wholesale + GST', 'Wholesale Price': '0' })], baseCtx())
    expect(a.rows[0]!.warnings.join()).toMatch(/differs from the business setting \(retail incl\. GST \/ wholesale \+ GST\)/)
    expect(a.rows[0]!.errors.join()).toMatch(/Wholesale Price must be more than 0/)
    const ok = analyzeImport([HEADER, newVestRow({ 'Tax Basis': 'Retail incl. GST / Wholesale + GST' })], baseCtx())
    expect(ok.rows[0]!.warnings.join()).not.toMatch(/Tax Basis/)
  })

  it('warns when an attribute does not fit the category (size on a dhoti)', () => {
    const a = analyzeImport([HEADER, newVestRow({ Category: 'Dhotis', Size: 'S' })], baseCtx())
    expect(a.rows[0]!.warnings.join()).toMatch(/Size is not normally used for Dhotis/)
  })

  it('summarises the preview', () => {
    const a = analyzeImport(
      [
        HEADER,
        newVestRow(),
        newVestRow({ SKU: 'VST-1-M', Size: 'M', 'Price Status': DRAFT_STATUS_TEXT }),
        newVestRow({ 'Product Code': '5045000', 'Product Name': 'Test 2 in 1', Category: 'Dhotis', SKU: 'EX-1', Size: '', 'Retail Price': '500', 'Wholesale Price': '450' }),
        newVestRow({ SKU: '' }),
      ],
      baseCtx(),
    )
    expect(summarizeAnalysis(a)).toMatchObject({
      rows: 4,
      ready: 3,
      withErrors: 1,
      newProducts: 1,
      newVariants: 2,
      existingMatched: 1,
      livePrices: 2,
      draftSuggestions: 2,
      draftRows: 1,
      missingGstRate: 2,
      missingHsn: 3,
    })
  })
})

describe('buildImportPlan', () => {
  it('groups rows by product code and lists attributes to create', () => {
    const a = analyzeImport([HEADER, newVestRow({ Size: 'XL' }), newVestRow({ SKU: 'VST-1-M', Size: 'M' }), newVestRow({ SKU: '' })], baseCtx())
    const plan = buildImportPlan(a, baseCtx())
    expect(plan.products).toHaveLength(1)
    expect(plan.products[0]!.variants.map((v) => v.sku)).toEqual(['VST-1-S', 'VST-1-M'])
    expect(plan.attributesToCreate).toEqual([{ attribute: 'size', value: 'XL', categoryIds: ['cat-vests'] }])
    expect(plan.skipped).toHaveLength(1)
    expect(plan.skipped[0]!.line).toBe(4)
  })

  it('leaves existing variants untouched when nothing changes and keeps suggestions separate', () => {
    const row = newVestRow({ 'Product Code': '5045000', Category: 'Dhotis', SKU: 'EX-1', 'Retail Price': '999', 'Wholesale Price': '450', 'Price Status': DRAFT_STATUS_TEXT })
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
  it('DRAFT on an existing SKU never calls save_product and creates suggestions only', async () => {
    const row = newVestRow({ 'Product Code': '5045000', Category: 'Dhotis', SKU: 'EX-1', 'Retail Price': '999', 'Wholesale Price': '888', 'Price Status': DRAFT_STATUS_TEXT })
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
    expect(saved[0]!.taxRateId).toBe('tax-5') // the HSN's configured default, not a guess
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

// ---------------------------------------------------------------------------
// The repository template (INITIAL_PRODUCT_IMPORT_TEMPLATE.csv) against a context like the seeded database
// ---------------------------------------------------------------------------
describe('INITIAL_PRODUCT_IMPORT_TEMPLATE.csv', () => {
  const categories = [
    'Bedsheets', 'Lungi', 'Dhotis', 'Towels', 'Bath towels', 'Hand towels', 'Face towels', 'Trousers', 'Vests', 'Briefs',
    'Cotton fabrics', 'Linen fabrics', 'Silk products', 'Handloom products', 'Other textile products',
  ].map((name) => ({ id: `cat-${name}`, name }))
  const brands = ['Ramraj', 'Jansons', 'Poomex', 'Uthayam', 'Everyday', 'Uthsav', 'Bamboo', 'RoyalKing'].map((name) => ({ id: `br-${name}`, name }))
  const sizes = ['S', 'M', 'L', 'XL', 'XXL', 'XXXL', 'Single', 'Double', 'King size', 'Queen size', 'Bath towel', 'Hand towel', 'Face towel']
  // No GST rates and no HSN codes are configured: the template must not depend on any.
  const ctx = baseCtx({
    categories,
    brands,
    attributes: sizes.map((value) => ({ id: `sz-${value}`, attribute: 'size' as const, value })),
    hsnCodes: [],
    taxRates: [],
    existingVariants: [
      {
        variantId: 'v-ramraj',
        productId: 'p-ramraj',
        productCode: '5045000',
        productName: 'Ramraj 2 in 1',
        sku: '5045000',
        barcode: null,
        uom: 'piece',
        retailPrice: 450,
        wholesalePrice: 400,
      },
    ],
  })
  const analysis = analyzeImport(parseCsv(templateCsv), ctx)

  it('uses exactly the template columns and has no row errors', () => {
    expect(parseCsv(templateCsv)[0]).toEqual(TEMPLATE_HEADERS)
    expect(analysis.fileErrors).toEqual([])
    expect(analysis.unknownColumns).toEqual([])
    expect(analysis.rows.filter((r) => r.errors.length > 0).map((r) => [r.line, r.errors])).toEqual([])
  })

  it('keeps Ramraj 2 in 1 as the existing CONFIRMED 450 / 400 product (matched, unchanged, not duplicated)', () => {
    const ramraj = analysis.rows.filter((r) => r.values.productName === 'Ramraj 2 in 1')
    expect(ramraj).toHaveLength(1)
    const r = ramraj[0]!
    expect(r.priceStatus).toBe('CONFIRMED')
    expect(r.existingVariantId).toBe('v-ramraj')
    expect(r.prices).toEqual([
      { tier: 'retail', price: 450, current: 450, action: 'unchanged' },
      { tier: 'wholesale', price: 400, current: 400, action: 'unchanged' },
    ])
  })

  it('marks every other row DRAFT with prices only as suggestions within ₹60–₹400, and no GST/HSN/cost/stock values', () => {
    const others = analysis.rows.filter((r) => r.values.productCode !== '5045000')
    expect(others.length).toBeGreaterThan(20)
    for (const r of others) {
      expect(r.priceStatus).toBe('DRAFT')
      expect(r.values.gstRate).toBe('')
      expect(r.values.hsn).toBe('')
      expect(r.values.purchaseCost).toBe('')
      expect(r.values.warehouseOpening + r.values.retailOpening).toBe('')
      for (const p of r.prices) {
        expect(p.action).toBe('suggest')
        expect(p.price).toBeGreaterThanOrEqual(60)
        expect(p.price).toBeLessThanOrEqual(400)
      }
    }
    const plan = buildImportPlan(analysis, ctx)
    expect(plan.products.flatMap((p) => p.variants).every((v) => Object.keys(v.livePrices).length === 0)).toBe(true)
    expect(plan.products.every((p) => p.taxRateId === null)).toBe(true)
    expect(summarizeAnalysis(analysis)).toMatchObject({ withErrors: 0, livePrices: 0, existingMatched: 1 })
  })

  it('uses category-appropriate attributes (no attribute warnings)', () => {
    expect(analysis.rows.flatMap((r) => r.warnings).filter((w) => /not normally used/.test(w))).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// SAMPLE_PRODUCT_CATALOGUE.csv against a context matching the HOSTED catalogue (2026-12-11):
// both existing products, seeded categories/brands/sizes, no GST rates or HSN codes.
// ---------------------------------------------------------------------------
describe('SAMPLE_PRODUCT_CATALOGUE.csv', () => {
  const categories = [
    'Bedsheets', 'Lungi', 'Dhotis', 'Towels', 'Bath towels', 'Hand towels', 'Face towels', 'Trousers', 'Vests', 'Briefs',
    'Cotton fabrics', 'Linen fabrics', 'Silk products', 'Handloom products', 'Other textile products',
  ].map((name) => ({ id: `cat-${name}`, name }))
  const brands = ['Ramraj', 'Jansons', 'Poomex', 'Uthayam', 'Everyday', 'Uthsav', 'Bamboo', 'RoyalKing'].map((name) => ({ id: `br-${name}`, name }))
  const sizes = ['S', 'M', 'L', 'XL', 'XXL', 'XXXL', 'Single', 'Double', 'King size', 'Queen size', 'Bath towel', 'Hand towel', 'Face towel']
  const existing = (code: string, name: string, retail: number, wholesale: number) => ({
    variantId: `v-${code}`, productId: `p-${code}`, productCode: code, productName: name, sku: code, barcode: null,
    uom: 'piece' as const, retailPrice: retail, wholesalePrice: wholesale,
  })
  const ctx = baseCtx({
    categories,
    brands,
    attributes: sizes.map((value) => ({ id: `sz-${value}`, attribute: 'size' as const, value })),
    hsnCodes: [],
    taxRates: [],
    existingVariants: [existing('5045000', 'Ramraj 2 in 1', 450, 400), existing('5047000', 'ramraj kalyanam', 500, 460)],
  })
  const analysis = analyzeImport(parseCsv(sampleCsv), ctx)
  const plan = buildImportPlan(analysis, ctx)

  it('has 18 products / 30 rows with no errors', () => {
    expect(analysis.fileErrors).toEqual([])
    expect(analysis.rows.filter((r) => r.errors.length > 0).map((r) => [r.line, r.errors])).toEqual([])
    expect(new Set(analysis.rows.map((r) => r.values.productCode)).size).toBe(18)
    expect(analysis.rows).toHaveLength(30)
  })

  it('matches Ramraj 2 in 1 (450 / 400) unchanged, does not touch ramraj kalyanam, and duplicates nothing', () => {
    const ramraj = analysis.rows.filter((r) => r.values.productCode === '5045000')
    expect(ramraj).toHaveLength(1)
    expect(ramraj[0]!.existingVariantId).toBe('v-5045000')
    expect(ramraj[0]!.prices.map((p) => p.action)).toEqual(['unchanged', 'unchanged'])
    expect(analysis.rows.some((r) => r.values.productCode === '5047000' || r.values.sku === '5047000')).toBe(false)
    // Ramraj 2 in 1 is planned against its existing product with nothing to create; ramraj kalyanam is not in the plan at all.
    const ramrajPlan = plan.products.filter((p) => p.productCode === '5045000')
    expect(ramrajPlan).toHaveLength(1)
    expect(ramrajPlan[0]).toMatchObject({ existingProductId: 'p-5045000', variants: [], suggestions: [] })
    expect(plan.products.some((p) => p.productCode === '5047000')).toBe(false)
    // Exactly 17 new SAMPLE products are created.
    expect(plan.products.filter((p) => p.existingProductId === null).map((p) => p.productCode).every((c) => c.startsWith('SMPL-'))).toBe(true)
    expect(plan.products.filter((p) => p.existingProductId === null)).toHaveLength(17)
  })

  it('keeps every new product as SAMPLE data with DRAFT prices only (no live prices, GST, HSN, cost or stock)', () => {
    const sample = analysis.rows.filter((r) => r.values.productCode !== '5045000')
    for (const r of sample) {
      expect(r.values.productCode.startsWith('SMPL-')).toBe(true)
      expect(r.values.notes).toMatch(/SAMPLE \/ TEST DATA/)
      expect(r.priceStatus === 'DRAFT' || (r.values.retailPrice === '' && r.values.wholesalePrice === '')).toBe(true)
      expect([r.values.gstRate, r.values.hsn, r.values.purchaseCost, r.values.warehouseOpening, r.values.retailOpening, r.values.stockLocation]).toEqual(['', '', '', '', '', ''])
      for (const p of r.prices) expect(p.action).toBe('suggest')
    }
    expect(plan.products.flatMap((p) => p.variants).every((v) => Object.keys(v.livePrices).length === 0)).toBe(true)
    expect(summarizeAnalysis(analysis)).toMatchObject({ withErrors: 0, livePrices: 0, existingMatched: 1 })
  })

  it('uses metres only for fabrics and category-appropriate attributes', () => {
    const fabrics = analysis.rows.filter((r) => /fabrics|products$/.test(r.values.category) && r.values.category !== 'Other textile products')
    expect(fabrics.every((r) => r.unitKind === 'meter')).toBe(true)
    expect(analysis.rows.filter((r) => !fabrics.includes(r)).every((r) => r.unitKind === 'piece')).toBe(true)
    expect(analysis.rows.flatMap((r) => r.warnings).filter((w) => /not normally used/.test(w))).toEqual([])
  })
})
