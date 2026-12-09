/**
 * Pure CSV-import logic for the product catalogue: column mapping, per-row
 * validation and grouping rows into per-product save plans. No React, no API
 * calls (see import-runner.ts for execution) — unit-tested in catalog-import.test.ts.
 *
 * Safety rules (owner requirements):
 * - Price Status NEEDS_OWNER_CONFIRMATION never sets a live price; it becomes a
 *   pending price suggestion.
 * - Price Status CONFIRMED sets a live price only for users with pricing.manage;
 *   otherwise it also becomes a suggestion.
 * - Existing variants (matched by SKU) keep their attributes; their live price
 *   changes only for CONFIRMED rows with pricing.manage.
 * - Opening quantities are shown but never posted as stock.
 */
import type { AttributeKind, PriceTier, UomKind } from '@/data/models'

import { BARCODE_RE, MONEY_RE, PRODUCT_CODE_RE, QUANTITY_RE, SKU_RE } from './catalog-utils'
import { stripFormulaGuard } from '@/lib/csv'

import { isBlankRow } from './csv'

export type ColumnKey =
  | 'productName'
  | 'productCode'
  | 'category'
  | 'brand'
  | 'unit'
  | 'sku'
  | 'barcode'
  | 'size'
  | 'colour'
  | 'design'
  | 'fabric'
  | 'width'
  | 'length'
  | 'dimension'
  | 'gsm'
  | 'hsn'
  | 'purchaseCost'
  | 'retailPrice'
  | 'wholesalePrice'
  | 'priceStatus'
  | 'warehouseOpening'
  | 'retailOpening'
  | 'notes'

/** Template header, in order. */
export const IMPORT_COLUMNS: { key: ColumnKey; header: string }[] = [
  { key: 'productName', header: 'Product Name' },
  { key: 'productCode', header: 'Product Code' },
  { key: 'category', header: 'Category' },
  { key: 'brand', header: 'Brand' },
  { key: 'unit', header: 'Unit (meter|piece)' },
  { key: 'sku', header: 'SKU' },
  { key: 'barcode', header: 'Barcode' },
  { key: 'size', header: 'Size' },
  { key: 'colour', header: 'Colour' },
  { key: 'design', header: 'Design' },
  { key: 'fabric', header: 'Fabric' },
  { key: 'width', header: 'Width' },
  { key: 'length', header: 'Length' },
  { key: 'dimension', header: 'Dimension' },
  { key: 'gsm', header: 'GSM' },
  { key: 'hsn', header: 'HSN' },
  { key: 'purchaseCost', header: 'Purchase Cost' },
  { key: 'retailPrice', header: 'Retail Price' },
  { key: 'wholesalePrice', header: 'Wholesale Price' },
  { key: 'priceStatus', header: 'Price Status' },
  { key: 'warehouseOpening', header: 'Warehouse Opening Quantity' },
  { key: 'retailOpening', header: 'Retail Opening Quantity' },
  { key: 'notes', header: 'Notes' },
]

const REQUIRED_COLUMNS: ColumnKey[] = ['productName', 'productCode', 'category', 'unit', 'sku']

/** Attribute columns in the CSV and the attribute kind they map to. */
export const IMPORT_ATTRIBUTES: { key: ColumnKey & AttributeKind; label: string }[] = [
  { key: 'size', label: 'Size' },
  { key: 'colour', label: 'Colour' },
  { key: 'design', label: 'Design' },
  { key: 'fabric', label: 'Fabric' },
  { key: 'width', label: 'Width' },
  { key: 'length', label: 'Length' },
  { key: 'dimension', label: 'Dimension' },
  { key: 'gsm', label: 'GSM' },
]

export const PRICE_STATUSES = ['CONFIRMED', 'NEEDS_OWNER_CONFIRMATION'] as const
export type PriceStatus = (typeof PRICE_STATUSES)[number]

export const OPENING_STOCK_NOTE = 'Opening stock is not created by import; enter actual counts via Inventory → Receive once counted.'

const normHeader = (h: string): string =>
  h
    .toLowerCase()
    .replace(/\(.*?\)/g, '')
    .replace(/[^a-z0-9]/g, '')
const HEADER_ALIASES: Record<string, ColumnKey> = {
  ...Object.fromEntries(IMPORT_COLUMNS.map((c) => [normHeader(c.header), c.key])),
  color: 'colour',
  uom: 'unit',
  hsncode: 'hsn',
  cost: 'purchaseCost',
  name: 'productName',
  code: 'productCode',
}

const lc = (s: string) => s.trim().toLowerCase()

// ---------------------------------------------------------------------------
// Context & results
// ---------------------------------------------------------------------------
export interface ImportContext {
  categories: { id: string; name: string }[]
  brands: { id: string; name: string }[]
  attributes: { id: string; attribute: AttributeKind; value: string }[]
  units: { id: string; kind: UomKind }[]
  hsnCodes: { id: string; code: string; defaultTaxRateId: string | null }[]
  /** Current catalogue (one row per variant), e.g. from api.catalog.listItems({ includeInactive: true }). */
  existingVariants: {
    variantId: string
    productId: string
    productCode: string
    productName: string
    sku: string
    barcode: string | null
    uom: UomKind
    retailPrice: number | null
    wholesalePrice: number | null
  }[]
  canManageCatalog: boolean
  canManagePricing: boolean
}

export type PriceAction = 'live' | 'suggest' | 'unchanged'

export interface TierPlan {
  tier: PriceTier
  price: number
  /** Live price now (existing variants), null when none. */
  current: number | null
  action: PriceAction
}

export interface ImportRow {
  /** Line number in the file (header = line 1). */
  line: number
  values: Record<ColumnKey, string>
  errors: string[]
  warnings: string[]
  /** Neutral notes: "will be created", "update existing variant", … */
  info: string[]
  categoryId: string | null
  unitKind: UomKind | null
  existingVariantId: string | null
  existingProductId: string | null
  prices: TierPlan[]
  /** Parsed purchase cost; null when blank, ignored or invalid. */
  purchaseCost: number | null
  priceStatus: PriceStatus | null
}

export interface ImportAnalysis {
  fileErrors: string[]
  rows: ImportRow[]
  hasOpeningQuantities: boolean
}

// ---------------------------------------------------------------------------
// Parsing helpers
// ---------------------------------------------------------------------------
/** "₹1,250.50" → 1250.5; returns null for blank and NaN for invalid. */
export function parseMoney(raw: string): number | null {
  let s = raw.trim().replace(/^(₹|rs\.?|inr)\s*/i, '')
  if (s === '') return null
  if (/^\d{1,3}(,\d{2,3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '')
  return MONEY_RE.test(s) ? Number(s) : Number.NaN
}

export function parseUnit(raw: string): UomKind | null {
  const v = lc(raw)
  if (['meter', 'metre', 'meters', 'metres', 'm', 'mtr', 'mtrs'].includes(v)) return 'meter'
  if (['piece', 'pieces', 'pc', 'pcs', 'nos', 'no'].includes(v)) return 'piece'
  return null
}

export function parsePriceStatus(raw: string): PriceStatus | null {
  const v = raw.trim().toUpperCase().replace(/[\s-]+/g, '_')
  return (PRICE_STATUSES as readonly string[]).includes(v) ? (v as PriceStatus) : null
}

// ---------------------------------------------------------------------------
// Analysis
// ---------------------------------------------------------------------------
export function analyzeImport(table: string[][], ctx: ImportContext): ImportAnalysis {
  const fileErrors: string[] = []
  const header = table[0]
  if (!header || isBlankRow(header)) return { fileErrors: ['The file is empty.'], rows: [], hasOpeningQuantities: false }

  const colIndex = new Map<ColumnKey, number>()
  header.forEach((h, i) => {
    const key = HEADER_ALIASES[normHeader(h)]
    if (key && !colIndex.has(key)) colIndex.set(key, i)
  })
  const missing = REQUIRED_COLUMNS.filter((k) => !colIndex.has(k))
  if (missing.length) {
    const names = missing.map((k) => IMPORT_COLUMNS.find((c) => c.key === k)?.header ?? k)
    fileErrors.push(`Missing required column(s): ${names.join(', ')}. Download the template for the expected columns.`)
    return { fileErrors, rows: [], hasOpeningQuantities: false }
  }

  const categoryByName = new Map<string, string>()
  for (const c of ctx.categories) if (!categoryByName.has(lc(c.name))) categoryByName.set(lc(c.name), c.id)
  const brandNames = new Set(ctx.brands.map((b) => lc(b.name)))
  const attrKeys = new Set(ctx.attributes.map((a) => `${a.attribute}|${lc(a.value)}`))
  const unitKinds = new Set(ctx.units.map((u) => u.kind))
  const hsnCodes = new Set(ctx.hsnCodes.map((h) => lc(h.code)))
  const variantBySku = new Map(ctx.existingVariants.map((v) => [lc(v.sku), v]))
  const productByCode = new Map<string, { productId: string; uom: UomKind; name: string }>()
  for (const v of ctx.existingVariants) {
    if (!productByCode.has(lc(v.productCode))) productByCode.set(lc(v.productCode), { productId: v.productId, uom: v.uom, name: v.productName })
  }

  const rows: ImportRow[] = []
  let hasOpeningQuantities = false
  table.slice(1).forEach((cells, i) => {
    if (isBlankRow(cells)) return
    const get = (k: ColumnKey) => {
      const idx = colIndex.get(k)
      return idx === undefined ? '' : stripFormulaGuard((cells[idx] ?? '').trim())
    }
    const values = Object.fromEntries(IMPORT_COLUMNS.map((c) => [c.key, get(c.key)])) as Record<ColumnKey, string>
    rows.push({
      line: i + 2,
      values,
      errors: [],
      warnings: [],
      info: [],
      categoryId: null,
      unitKind: null,
      existingVariantId: null,
      existingProductId: null,
      prices: [],
      purchaseCost: null,
      priceStatus: null,
    })
  })
  if (rows.length === 0) fileErrors.push('The file has a header but no data rows.')

  // Duplicate SKUs / barcodes inside the file: every occurrence is an error.
  const skuCount = new Map<string, number>()
  const barcodeCount = new Map<string, number>()
  for (const r of rows) {
    const s = lc(r.values.sku)
    if (s) skuCount.set(s, (skuCount.get(s) ?? 0) + 1)
    const b = lc(r.values.barcode)
    if (b) barcodeCount.set(b, (barcodeCount.get(b) ?? 0) + 1)
  }

  // First row of each product code defines the product (later rows must agree).
  const firstOfCode = new Map<string, ImportRow>()

  for (const r of rows) {
    const v = r.values
    const err = (m: string) => r.errors.push(m)

    // Required fields & formats
    if (!v.productName) err('Product Name is required')
    else if (v.productName.length > 160) err('Product Name is longer than 160 characters')
    if (!v.productCode) err('Product Code is required')
    else if (!PRODUCT_CODE_RE.test(v.productCode)) err('Product Code: 1–30 characters, letters, digits, . _ / -')
    if (!v.sku) err('SKU is required')
    else if (!SKU_RE.test(v.sku)) err('SKU: 1–40 characters, letters, digits, . _ / -')
    if (v.barcode && !BARCODE_RE.test(v.barcode)) err('Barcode: 4–48 characters, letters, digits and -')
    if (v.sku && (skuCount.get(lc(v.sku)) ?? 0) > 1) err(`SKU ${v.sku} appears more than once in this file`)
    if (v.barcode && (barcodeCount.get(lc(v.barcode)) ?? 0) > 1) err(`Barcode ${v.barcode} appears more than once in this file`)

    if (!v.category) err('Category is required')
    else {
      r.categoryId = categoryByName.get(lc(v.category)) ?? null
      if (!r.categoryId) err(`Unknown category "${v.category}" — add it in Catalogue masters first`)
    }

    if (!v.unit) err('Unit is required (meter or piece)')
    else {
      r.unitKind = parseUnit(v.unit)
      if (!r.unitKind) err(`Unit must be meter or piece (got "${v.unit}")`)
      else if (!unitKinds.has(r.unitKind)) err(`No ${r.unitKind} unit is set up`)
    }

    // Existing product / variant
    const product = v.productCode ? productByCode.get(lc(v.productCode)) : undefined
    r.existingProductId = product?.productId ?? null
    const existing = v.sku ? variantBySku.get(lc(v.sku)) : undefined
    if (existing) {
      if (lc(existing.productCode) !== lc(v.productCode)) {
        err(`SKU ${v.sku} already belongs to product ${existing.productCode} (${existing.productName})`)
      } else {
        r.existingVariantId = existing.variantId
        r.info.push('SKU already exists → update existing variant (attributes and barcode are kept)')
      }
    }
    if (product) {
      if (!r.existingVariantId) r.info.push(`New variant for existing product ${v.productCode}`)
      if (r.unitKind && product.uom !== r.unitKind) err(`Product ${v.productCode} already exists with unit ${product.uom}`)
    }

    // Product-level consistency within the file
    if (v.productCode) {
      const first = firstOfCode.get(lc(v.productCode))
      if (!first) firstOfCode.set(lc(v.productCode), r)
      else {
        const fields: [ColumnKey, string][] = [
          ['productName', 'Product Name'],
          ['category', 'Category'],
          ['brand', 'Brand'],
          ['unit', 'Unit'],
        ]
        for (const [k, label] of fields) {
          const a = k === 'unit' ? parseUnit(first.values[k]) ?? lc(first.values[k]) : lc(first.values[k])
          const b = k === 'unit' ? parseUnit(v[k]) ?? lc(v[k]) : lc(v[k])
          if (a !== b) err(`${label} differs from line ${first.line} for product code ${v.productCode}`)
        }
        if (v.hsn && first.values.hsn && lc(v.hsn) !== lc(first.values.hsn)) err(`HSN differs from line ${first.line} for product code ${v.productCode}`)
      }
    }

    // Brand / attributes / HSN (only matter for new products / new variants)
    const isNewProduct = !product
    if (v.brand && !brandNames.has(lc(v.brand))) {
      if (!isNewProduct) r.warnings.push(`Brand "${v.brand}" ignored: existing product details are not changed by import`)
      else if (ctx.canManageCatalog) r.info.push(`Brand "${v.brand}" will be created`)
      else err(`Unknown brand "${v.brand}"`)
    }
    if (product && lc(product.name) !== lc(v.productName) && v.productName) {
      r.warnings.push(`Existing product name "${product.name}" is kept (import does not change product details)`)
    }
    if (!r.existingVariantId) {
      for (const a of IMPORT_ATTRIBUTES) {
        const value = v[a.key]
        if (!value) continue
        if (value.length > 60) err(`${a.label} is longer than 60 characters`)
        else if (!attrKeys.has(`${a.key}|${lc(value)}`)) {
          if (ctx.canManageCatalog) r.info.push(`${a.label} "${value}" will be created`)
          else err(`Unknown ${a.label.toLowerCase()} "${value}"`)
        }
      }
    }
    if (v.hsn && isNewProduct && !hsnCodes.has(lc(v.hsn))) r.warnings.push(`HSN ${v.hsn} is not set up — the product is saved without an HSN code`)

    // Prices
    const retail = parseMoney(v.retailPrice)
    const wholesale = parseMoney(v.wholesalePrice)
    if (Number.isNaN(retail)) err('Retail Price must be an amount like 250 or 250.50')
    if (Number.isNaN(wholesale)) err('Wholesale Price must be an amount like 250 or 250.50')
    const hasPrice = (retail !== null && !Number.isNaN(retail)) || (wholesale !== null && !Number.isNaN(wholesale))
    r.priceStatus = parsePriceStatus(v.priceStatus)
    if (v.priceStatus && !r.priceStatus) err('Price Status must be CONFIRMED or NEEDS_OWNER_CONFIRMATION')
    else if (hasPrice && !r.priceStatus) err('Price Status is required when a price is given (CONFIRMED or NEEDS_OWNER_CONFIRMATION)')

    if (hasPrice && r.priceStatus) {
      const live = r.priceStatus === 'CONFIRMED' && ctx.canManagePricing
      if (r.priceStatus === 'CONFIRMED' && !ctx.canManagePricing) {
        r.warnings.push('You do not have the pricing permission: CONFIRMED prices are saved as suggestions for the owner to approve')
      }
      const tiers: [PriceTier, number | null, number | null][] = [
        ['retail', retail, existing && r.existingVariantId ? existing.retailPrice : null],
        ['wholesale', wholesale, existing && r.existingVariantId ? existing.wholesalePrice : null],
      ]
      for (const [tier, price, current] of tiers) {
        if (price === null || Number.isNaN(price)) continue
        const unchanged = current !== null && Math.round(current * 100) === Math.round(price * 100)
        r.prices.push({ tier, price, current, action: unchanged ? 'unchanged' : live ? 'live' : 'suggest' })
      }
    }

    // Purchase cost
    const cost = parseMoney(v.purchaseCost)
    if (Number.isNaN(cost)) err('Purchase Cost must be an amount like 180 or 180.50')
    else if (cost !== null) {
      if (ctx.canManagePricing) r.purchaseCost = cost
      else r.warnings.push('Purchase Cost ignored: changing costs needs the pricing permission')
    }

    // Opening quantities: shown, never posted.
    for (const [k, label] of [
      ['warehouseOpening', 'Warehouse Opening Quantity'],
      ['retailOpening', 'Retail Opening Quantity'],
    ] as const) {
      if (!v[k]) continue
      hasOpeningQuantities = true
      if (!QUANTITY_RE.test(v[k])) r.warnings.push(`${label} "${v[k]}" is not a valid quantity (it is not imported anyway)`)
    }
  }

  return { fileErrors, rows, hasOpeningQuantities }
}

// ---------------------------------------------------------------------------
// Plan
// ---------------------------------------------------------------------------
export interface PlannedVariant {
  line: number
  sku: string
  barcode: string | null
  /** Set for existing variants (their attributes come from the database, not the file). */
  existingVariantId: string | null
  /** Attribute values by kind (names; resolved to ids when running). Only used for new variants. */
  attributes: Partial<Record<AttributeKind, string>>
  /** Tiers whose LIVE price is set by this import. */
  livePrices: Partial<Record<PriceTier, number>>
  /** undefined = cost not sent. */
  purchaseCost: number | undefined
}

export interface PlannedSuggestion {
  line: number
  sku: string
  tier: PriceTier
  price: number
  notes: string | null
}

export interface ProductPlan {
  productCode: string
  existingProductId: string | null
  name: string
  categoryId: string
  brandName: string | null
  unitKind: UomKind
  hsnCode: string | null
  /** New variants, plus existing variants whose live price or cost changes. */
  variants: PlannedVariant[]
  suggestions: PlannedSuggestion[]
  /** Existing variants with nothing to change (prices equal, no cost). */
  unchangedLines: number[]
  lines: number[]
}

export interface ImportPlan {
  products: ProductPlan[]
  /** Brands to create (for new products), with the categories they are used in. */
  brandsToCreate: { name: string; categoryIds: string[] }[]
  /** Attribute values to create (for new variants), with the categories they are used in. */
  attributesToCreate: { attribute: AttributeKind; value: string; categoryIds: string[] }[]
  skipped: { line: number; reason: string }[]
}

export function buildImportPlan(analysis: ImportAnalysis, ctx: Pick<ImportContext, 'brands' | 'attributes'>): ImportPlan {
  const brandNames = new Set(ctx.brands.map((b) => lc(b.name)))
  const attrKeys = new Set(ctx.attributes.map((a) => `${a.attribute}|${lc(a.value)}`))
  const products = new Map<string, ProductPlan>()
  const brandsToCreate = new Map<string, { name: string; categoryIds: Set<string> }>()
  const attrsToCreate = new Map<string, { attribute: AttributeKind; value: string; categoryIds: Set<string> }>()
  const skipped: ImportPlan['skipped'] = []

  for (const r of analysis.rows) {
    if (r.errors.length > 0 || !r.categoryId || !r.unitKind) {
      skipped.push({ line: r.line, reason: r.errors.join('; ') || 'Invalid row' })
      continue
    }
    const v = r.values
    const key = lc(v.productCode)
    let plan = products.get(key)
    if (!plan) {
      plan = {
        productCode: v.productCode,
        existingProductId: r.existingProductId,
        name: v.productName,
        categoryId: r.categoryId,
        brandName: v.brand || null,
        unitKind: r.unitKind,
        hsnCode: v.hsn || null,
        variants: [],
        suggestions: [],
        unchangedLines: [],
        lines: [],
      }
      products.set(key, plan)
      if (!plan.existingProductId && plan.brandName && !brandNames.has(lc(plan.brandName))) {
        const b = brandsToCreate.get(lc(plan.brandName)) ?? { name: plan.brandName, categoryIds: new Set<string>() }
        b.categoryIds.add(plan.categoryId)
        brandsToCreate.set(lc(plan.brandName), b)
      }
    }
    plan.lines.push(r.line)

    const livePrices: Partial<Record<PriceTier, number>> = {}
    for (const p of r.prices) {
      if (p.action === 'live') livePrices[p.tier] = p.price
      else if (p.action === 'suggest') plan.suggestions.push({ line: r.line, sku: v.sku, tier: p.tier, price: p.price, notes: v.notes || null })
    }
    const purchaseCost = r.purchaseCost ?? undefined

    if (r.existingVariantId) {
      if (Object.keys(livePrices).length === 0 && purchaseCost === undefined) {
        plan.unchangedLines.push(r.line)
        continue
      }
      plan.variants.push({ line: r.line, sku: v.sku, barcode: null, existingVariantId: r.existingVariantId, attributes: {}, livePrices, purchaseCost })
      continue
    }

    const attributes: Partial<Record<AttributeKind, string>> = {}
    for (const a of IMPORT_ATTRIBUTES) {
      const value = v[a.key]
      if (!value) continue
      attributes[a.key] = value
      const k = `${a.key}|${lc(value)}`
      if (!attrKeys.has(k)) {
        const entry = attrsToCreate.get(k) ?? { attribute: a.key, value, categoryIds: new Set<string>() }
        entry.categoryIds.add(plan.categoryId)
        attrsToCreate.set(k, entry)
      }
    }
    plan.variants.push({ line: r.line, sku: v.sku, barcode: v.barcode || null, existingVariantId: null, attributes, livePrices, purchaseCost })
  }

  return {
    products: [...products.values()],
    brandsToCreate: [...brandsToCreate.values()].map((b) => ({ name: b.name, categoryIds: [...b.categoryIds] })),
    attributesToCreate: [...attrsToCreate.values()].map((a) => ({ attribute: a.attribute, value: a.value, categoryIds: [...a.categoryIds] })),
    skipped,
  }
}
