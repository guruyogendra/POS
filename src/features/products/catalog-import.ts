/**
 * Pure CSV-import logic for the product catalogue: column mapping, per-row
 * validation and grouping rows into per-product save plans. No React, no API
 * calls (see import-runner.ts for execution) — unit-tested in catalog-import.test.ts.
 *
 * Safety rules (owner requirements):
 * - Price Status "DRAFT — OWNER PRICE CONFIRMATION REQUIRED" never sets a live
 *   price; it becomes a pending price suggestion (Products → Price approvals).
 * - Price Status CONFIRMED sets a live price only for users with pricing.manage;
 *   otherwise it also becomes a suggestion.
 * - Existing products are matched by Product Code and variants by SKU, so they
 *   are never duplicated. Their details (name, brand, HSN, GST rate, attributes)
 *   are never changed by import; only a CONFIRMED live price can change.
 * - A new product whose name matches an existing product with another code is
 *   rejected (it would be a duplicate).
 * - GST Rate must name an existing configured tax rate; HSN codes must already be
 *   set up. Nothing tax-related is invented: blanks are imported as "not set" and flagged.
 * - Tax Basis and Stock Location columns are informational. No stock is ever created.
 */
import type { AttributeKind, PriceTier, UomKind } from '@/data/models'
import { stripFormulaGuard } from '@/lib/csv'

import { BARCODE_RE, HSN_RE, MONEY_RE, PRODUCT_CODE_RE, QUANTITY_RE, SKU_RE, taxBasisText, type TaxBasisSettings } from './catalog-utils'
import { attributeLabel, categoryProfileByName } from './category-profiles'
import { isBlankRow } from './csv'

export type ColumnKey =
  | 'productName'
  | 'productCode'
  | 'category'
  | 'brand'
  | 'variantLabel'
  | 'size'
  | 'dimension'
  | 'colour'
  | 'design'
  | 'fabric'
  | 'width'
  | 'length'
  | 'gsm'
  | 'unit'
  | 'sku'
  | 'barcode'
  | 'retailPrice'
  | 'wholesalePrice'
  | 'taxBasis'
  | 'gstRate'
  | 'hsn'
  | 'stockLocation'
  | 'priceStatus'
  | 'notes'
  // Optional legacy columns (accepted, not in the template)
  | 'purchaseCost'
  | 'warehouseOpening'
  | 'retailOpening'

/** Every column the importer understands, in template order (legacy columns last). */
export const IMPORT_COLUMNS: { key: ColumnKey; header: string; inTemplate: boolean }[] = [
  { key: 'productName', header: 'Product Name', inTemplate: true },
  { key: 'productCode', header: 'Product Code', inTemplate: true },
  { key: 'category', header: 'Category', inTemplate: true },
  { key: 'brand', header: 'Brand', inTemplate: true },
  { key: 'variantLabel', header: 'Variant Label', inTemplate: true },
  { key: 'size', header: 'Size', inTemplate: true },
  { key: 'dimension', header: 'Dimension', inTemplate: true },
  { key: 'colour', header: 'Colour', inTemplate: true },
  { key: 'design', header: 'Design', inTemplate: true },
  { key: 'fabric', header: 'Fabric', inTemplate: true },
  { key: 'width', header: 'Width', inTemplate: true },
  { key: 'length', header: 'Length', inTemplate: true },
  { key: 'gsm', header: 'GSM', inTemplate: true },
  { key: 'unit', header: 'Unit', inTemplate: true },
  { key: 'sku', header: 'SKU', inTemplate: true },
  { key: 'barcode', header: 'Barcode', inTemplate: true },
  { key: 'retailPrice', header: 'Retail Price', inTemplate: true },
  { key: 'wholesalePrice', header: 'Wholesale Price', inTemplate: true },
  { key: 'taxBasis', header: 'Tax Basis', inTemplate: true },
  { key: 'gstRate', header: 'GST Rate', inTemplate: true },
  { key: 'hsn', header: 'HSN', inTemplate: true },
  { key: 'stockLocation', header: 'Stock Location', inTemplate: true },
  { key: 'priceStatus', header: 'Price Status', inTemplate: true },
  { key: 'notes', header: 'Notes', inTemplate: true },
  { key: 'purchaseCost', header: 'Purchase Cost', inTemplate: false },
  { key: 'warehouseOpening', header: 'Warehouse Opening Quantity', inTemplate: false },
  { key: 'retailOpening', header: 'Retail Opening Quantity', inTemplate: false },
]

export const TEMPLATE_HEADERS = IMPORT_COLUMNS.filter((c) => c.inTemplate).map((c) => c.header)

const REQUIRED_COLUMNS: ColumnKey[] = ['productName', 'productCode', 'category', 'unit', 'sku']

/** Attribute columns in the CSV and the attribute kind they map to. */
export const IMPORT_ATTRIBUTES: { key: ColumnKey & AttributeKind; label: string }[] = [
  { key: 'size', label: 'Size' },
  { key: 'dimension', label: 'Dimension' },
  { key: 'colour', label: 'Colour' },
  { key: 'design', label: 'Design' },
  { key: 'fabric', label: 'Fabric' },
  { key: 'width', label: 'Width' },
  { key: 'length', label: 'Length' },
  { key: 'gsm', label: 'GSM' },
]

export const PRICE_STATUSES = ['CONFIRMED', 'DRAFT'] as const
export type PriceStatus = (typeof PRICE_STATUSES)[number]
/** How a draft price is written in the template. */
export const DRAFT_STATUS_TEXT = 'DRAFT — OWNER PRICE CONFIRMATION REQUIRED'

export const OPENING_STOCK_NOTE = 'No stock is created by import. Enter actual counted quantities via Inventory → Receive.'
export const TAX_BASIS_NOTE =
  'Tax Basis is a business setting (Settings → GST), not a per-row value: retail prices include GST and wholesale prices are before GST by default. The column is informational.'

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
  variant: 'variantLabel',
  variantname: 'variantLabel',
  sizedimension: 'size',
  gstratereference: 'gstRate',
  gst: 'gstRate',
  taxrate: 'gstRate',
  pricetaxbasis: 'taxBasis',
  location: 'stockLocation',
}

const lc = (s: string) => s.trim().toLowerCase()
const normName = (s: string) => lc(s).replace(/\s+/g, ' ')

// ---------------------------------------------------------------------------
// Context & results
// ---------------------------------------------------------------------------
export interface ImportContext {
  categories: { id: string; name: string }[]
  brands: { id: string; name: string }[]
  attributes: { id: string; attribute: AttributeKind; value: string }[]
  units: { id: string; kind: UomKind }[]
  hsnCodes: { id: string; code: string; defaultTaxRateId: string | null }[]
  /** Configured GST rates (Settings → GST). The GST Rate column must match a NAME. */
  taxRates: { id: string; name: string; ratePercent: number; isActive: boolean }[]
  /** Per-channel price tax basis; null/undefined while unknown. */
  taxBasis: TaxBasisSettings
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
    hsnCode?: string | null
    gstRatePercent?: number | null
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
  /** GST rate the product will have (new products) or has (existing, when known); null = not set. */
  taxRateId: string | null
  /** True when the product will have no GST rate (cannot be billed). */
  missingGstRate: boolean
  /** True when the product will have no HSN code (B2B invoices need one). */
  missingHsn: boolean
}

export interface ImportAnalysis {
  fileErrors: string[]
  rows: ImportRow[]
  hasOpeningQuantities: boolean
  /** Columns in the file that are not recognised (ignored). */
  unknownColumns: string[]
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

/** CONFIRMED, or DRAFT for "DRAFT — OWNER PRICE CONFIRMATION REQUIRED" / "DRAFT" / legacy NEEDS_OWNER_CONFIRMATION. */
export function parsePriceStatus(raw: string): PriceStatus | null {
  const v = raw
    .trim()
    .toUpperCase()
    .replace(/[\s\-–—:]+/g, '_')
    .replace(/^_+|_+$/g, '')
  if (v === 'CONFIRMED') return 'CONFIRMED'
  if (v === 'DRAFT' || v.startsWith('DRAFT_') || v === 'NEEDS_OWNER_CONFIRMATION') return 'DRAFT'
  return null
}

const normBasis = (s: string) => lc(s).replace(/[^a-z+]/g, '')

// ---------------------------------------------------------------------------
// Analysis
// ---------------------------------------------------------------------------
export function analyzeImport(table: string[][], ctx: ImportContext): ImportAnalysis {
  const fileErrors: string[] = []
  const header = table[0]
  if (!header || isBlankRow(header)) return { fileErrors: ['The file is empty.'], rows: [], hasOpeningQuantities: false, unknownColumns: [] }

  const colIndex = new Map<ColumnKey, number>()
  const unknownColumns: string[] = []
  header.forEach((h, i) => {
    const key = HEADER_ALIASES[normHeader(h)]
    if (key && !colIndex.has(key)) colIndex.set(key, i)
    else if (!key && h.trim()) unknownColumns.push(h.trim())
  })
  const missing = REQUIRED_COLUMNS.filter((k) => !colIndex.has(k))
  if (missing.length) {
    const names = missing.map((k) => IMPORT_COLUMNS.find((c) => c.key === k)?.header ?? k)
    fileErrors.push(`Missing required column(s): ${names.join(', ')}. Download the template for the expected columns.`)
    return { fileErrors, rows: [], hasOpeningQuantities: false, unknownColumns }
  }

  const categoryByName = new Map<string, { id: string; name: string }>()
  for (const c of ctx.categories) if (!categoryByName.has(lc(c.name))) categoryByName.set(lc(c.name), c)
  const brandNames = new Set(ctx.brands.map((b) => lc(b.name)))
  const attrKeys = new Set(ctx.attributes.map((a) => `${a.attribute}|${lc(a.value)}`))
  const unitKinds = new Set(ctx.units.map((u) => u.kind))
  const hsnByCode = new Map(ctx.hsnCodes.map((h) => [lc(h.code), h]))
  const taxRateByName = new Map(ctx.taxRates.map((t) => [normName(t.name), t]))
  const taxRateById = new Map(ctx.taxRates.map((t) => [t.id, t]))
  const variantBySku = new Map(ctx.existingVariants.map((v) => [lc(v.sku), v]))
  const variantByBarcode = new Map(ctx.existingVariants.filter((v) => v.barcode).map((v) => [lc(v.barcode ?? ''), v]))
  const productByCode = new Map<string, (typeof ctx.existingVariants)[number]>()
  const productByName = new Map<string, (typeof ctx.existingVariants)[number]>()
  for (const v of ctx.existingVariants) {
    if (!productByCode.has(lc(v.productCode))) productByCode.set(lc(v.productCode), v)
    if (!productByName.has(normName(v.productName))) productByName.set(normName(v.productName), v)
  }
  const expectedBasis = taxBasisText(ctx.taxBasis)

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
      taxRateId: null,
      missingGstRate: false,
      missingHsn: false,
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
  // First product code seen for each product name (same name under two codes is suspicious).
  const codeOfName = new Map<string, { code: string; line: number }>()

  for (const r of rows) {
    const v = r.values
    const err = (m: string) => r.errors.push(m)
    const warn = (m: string) => r.warnings.push(m)

    // Required fields & formats
    if (!v.productName) err('Product Name is required')
    else if (v.productName.length > 160) err('Product Name is longer than 160 characters')
    if (!v.productCode) err('Product Code is required')
    else if (!PRODUCT_CODE_RE.test(v.productCode)) err('Product Code: 1–30 characters, letters, digits, . _ / -')
    if (!v.sku) err('SKU is required')
    else if (!SKU_RE.test(v.sku)) err('SKU: 1–40 characters, letters, digits, . _ / -')
    if (v.barcode && !BARCODE_RE.test(v.barcode)) err('Barcode: 4–48 characters, letters, digits and -')
    if (v.sku && (skuCount.get(lc(v.sku)) ?? 0) > 1) err(`Duplicate: SKU ${v.sku} appears more than once in this file`)
    if (v.barcode && (barcodeCount.get(lc(v.barcode)) ?? 0) > 1) err(`Duplicate: barcode ${v.barcode} appears more than once in this file`)

    let categoryName = ''
    if (!v.category) err('Category is required')
    else {
      const cat = categoryByName.get(lc(v.category))
      r.categoryId = cat?.id ?? null
      categoryName = cat?.name ?? ''
      if (!cat) err(`Unknown category "${v.category}" — add it in Catalogue masters → Categories first`)
    }

    if (!v.unit) err('Unit is required (meter or piece)')
    else {
      r.unitKind = parseUnit(v.unit)
      if (!r.unitKind) err(`Invalid unit "${v.unit}" — use meter or piece`)
      else if (!unitKinds.has(r.unitKind)) err(`No ${r.unitKind} unit is set up`)
    }

    // Existing product / variant (matched by code / SKU — never duplicated)
    const product = v.productCode ? productByCode.get(lc(v.productCode)) : undefined
    r.existingProductId = product?.productId ?? null
    const existing = v.sku ? variantBySku.get(lc(v.sku)) : undefined
    if (existing) {
      if (lc(existing.productCode) !== lc(v.productCode)) {
        err(`Duplicate: SKU ${v.sku} already belongs to product ${existing.productCode} (${existing.productName})`)
      } else {
        r.existingVariantId = existing.variantId
        r.info.push('Existing SKU → matched, not duplicated (its attributes and barcode are kept)')
      }
    }
    if (v.barcode && !r.existingVariantId) {
      const owner = variantByBarcode.get(lc(v.barcode))
      if (owner) err(`Duplicate: barcode ${v.barcode} is already used by SKU ${owner.sku} (${owner.productName})`)
    }
    if (product) {
      if (!r.existingVariantId) r.info.push(`New variant for existing product ${product.productCode}`)
      if (r.unitKind && product.uom !== r.unitKind) err(`Product ${v.productCode} already exists with unit ${product.uom}`)
      if (v.productName && normName(product.productName) !== normName(v.productName)) {
        warn(`Existing product name "${product.productName}" is kept (import does not change product details)`)
      }
    } else if (v.productName) {
      const sameName = productByName.get(normName(v.productName))
      if (sameName) {
        err(`Duplicate: a product named "${sameName.productName}" already exists with code ${sameName.productCode} — use that Product Code to match it`)
      }
    }
    if (v.productName && v.productCode) {
      const seen = codeOfName.get(normName(v.productName))
      if (!seen) codeOfName.set(normName(v.productName), { code: v.productCode, line: r.line })
      else if (lc(seen.code) !== lc(v.productCode)) {
        warn(`Same product name as line ${seen.line} but a different Product Code (${seen.code}) — this creates two separate products`)
      }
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
          const a = k === 'unit' ? (parseUnit(first.values[k]) ?? lc(first.values[k])) : normName(first.values[k])
          const b = k === 'unit' ? (parseUnit(v[k]) ?? lc(v[k])) : normName(v[k])
          if (a !== b) err(`${label} differs from line ${first.line} for product code ${v.productCode}`)
        }
        if (lc(v.hsn) !== lc(first.values.hsn)) err(`HSN differs from line ${first.line} for product code ${v.productCode}`)
        if (normName(v.gstRate) !== normName(first.values.gstRate)) err(`GST Rate differs from line ${first.line} for product code ${v.productCode}`)
      }
    }

    // Brand (must exist: typos would otherwise create stray brands)
    if (v.brand && !brandNames.has(lc(v.brand))) {
      if (product) warn(`Brand "${v.brand}" ignored: existing product details are not changed by import`)
      else err(`Unknown brand "${v.brand}" — add it in Catalogue masters → Brands first (or leave Brand blank)`)
    }

    // Attributes (only matter for new variants)
    const profile = categoryProfileByName(categoryName || v.category)
    if (!r.existingVariantId) {
      for (const a of IMPORT_ATTRIBUTES) {
        const value = v[a.key]
        if (!value) continue
        if (value.length > 60) err(`${a.label} is longer than 60 characters`)
        else if (!attrKeys.has(`${a.key}|${lc(value)}`)) {
          if (ctx.canManageCatalog) r.info.push(`${a.label} "${value}" will be created`)
          else err(`Unknown ${a.label.toLowerCase()} "${value}"`)
        }
        if (profile.id !== 'general' && !profile.kinds.includes(a.key)) {
          warn(`${a.label} is not normally used for ${categoryName || v.category} (expected: ${profile.kinds.map((k) => attributeLabel(k, profile)).join(', ')})`)
        }
      }
    }

    // GST rate (must name a configured rate; never guessed)
    const rate = v.gstRate ? taxRateByName.get(normName(v.gstRate)) : undefined
    if (v.gstRate && !rate) {
      err(`Unknown GST rate "${v.gstRate}" — it must match the name of a GST rate configured in Settings → GST (or leave it blank)`)
    } else if (rate && !rate.isActive) warn(`GST rate "${rate.name}" is inactive`)

    // HSN (optional; 4, 6 or 8 digits; must already be set up)
    const hsnValid = !v.hsn || HSN_RE.test(v.hsn)
    if (!hsnValid) err(`Invalid HSN "${v.hsn}" — use 4, 6 or 8 digits (or leave it blank)`)
    const hsn = v.hsn && hsnValid ? hsnByCode.get(lc(v.hsn)) : undefined

    if (product) {
      if (v.gstRate && rate && product.gstRatePercent !== undefined && product.gstRatePercent !== rate.ratePercent) {
        warn(`GST Rate ignored: the existing product's GST rate is not changed by import (edit the product instead)`)
      }
      if (v.hsn && hsnValid && product.hsnCode !== undefined && lc(product.hsnCode ?? '') !== lc(v.hsn)) {
        warn(`HSN ignored: the existing product's HSN is not changed by import (edit the product instead)`)
      }
      r.missingGstRate = product.gstRatePercent === null
      r.missingHsn = product.hsnCode === null
    } else {
      if (v.hsn && hsnValid && !hsn) warn(`HSN ${v.hsn} is not set up in Catalogue masters → HSN codes — the product is saved without an HSN code`)
      r.taxRateId = rate?.id ?? hsn?.defaultTaxRateId ?? null
      if (!rate && r.taxRateId) {
        r.info.push(`GST rate taken from the HSN ${hsn?.code ?? ''} default (${taxRateById.get(r.taxRateId)?.name ?? 'configured rate'})`)
      } else if (rate && hsn?.defaultTaxRateId && hsn.defaultTaxRateId !== rate.id) {
        warn(`GST Rate "${rate.name}" differs from the default rate of HSN ${hsn.code} — please double-check with the accountant`)
      }
      r.missingGstRate = r.taxRateId === null
      r.missingHsn = !hsn
    }
    if (r.missingGstRate) warn('GST rate not set — this product cannot be billed until the owner/accountant sets it')
    if (r.missingHsn) r.info.push('HSN not set — needed before B2B (GSTIN) invoices')

    // Tax basis: informational, compared with the business setting
    if (v.taxBasis && expectedBasis && normBasis(v.taxBasis) !== normBasis(expectedBasis)) {
      warn(`Tax Basis "${v.taxBasis}" differs from the business setting (${expectedBasis}). It is informational only — the setting decides how prices are billed.`)
    }

    // Stock location: informational only
    if (v.stockLocation) r.info.push(`Stock location "${v.stockLocation}" noted — no stock is created by import`)

    // Prices
    const retail = parseMoney(v.retailPrice)
    const wholesale = parseMoney(v.wholesalePrice)
    if (Number.isNaN(retail)) err('Invalid Retail Price — use an amount like 250 or 250.50')
    else if (retail === 0) err('Retail Price must be more than 0 (leave it blank if unknown)')
    if (Number.isNaN(wholesale)) err('Invalid Wholesale Price — use an amount like 250 or 250.50')
    else if (wholesale === 0) err('Wholesale Price must be more than 0 (leave it blank if unknown)')
    const ok = (p: number | null): p is number => p !== null && !Number.isNaN(p) && p > 0
    if (ok(retail) && ok(wholesale) && wholesale > retail) {
      warn('Wholesale Price is higher than Retail Price — please check (retail is incl. GST, wholesale is before GST by default)')
    }
    const hasPrice = ok(retail) || ok(wholesale)
    r.priceStatus = parsePriceStatus(v.priceStatus)
    if (v.priceStatus && !r.priceStatus) err(`Price Status must be CONFIRMED or ${DRAFT_STATUS_TEXT}`)
    else if (hasPrice && !r.priceStatus) err(`Price Status is required when a price is given (CONFIRMED or ${DRAFT_STATUS_TEXT})`)

    if (hasPrice && r.priceStatus) {
      const live = r.priceStatus === 'CONFIRMED' && ctx.canManagePricing
      if (r.priceStatus === 'CONFIRMED' && !ctx.canManagePricing) {
        warn('You do not have the pricing permission: CONFIRMED prices are saved as suggestions for the owner to approve')
      }
      if (r.priceStatus === 'DRAFT') warn('DRAFT price — sent to Price approvals as a suggestion; it is NOT a live price until the owner approves it')
      const tiers: [PriceTier, number | null, number | null][] = [
        ['retail', retail, existing && r.existingVariantId ? existing.retailPrice : null],
        ['wholesale', wholesale, existing && r.existingVariantId ? existing.wholesalePrice : null],
      ]
      for (const [tier, price, current] of tiers) {
        if (!ok(price)) continue
        const unchanged = current !== null && Math.round(current * 100) === Math.round(price * 100)
        r.prices.push({ tier, price, current, action: unchanged ? 'unchanged' : live ? 'live' : 'suggest' })
      }
    }
    if (!r.existingVariantId && !r.prices.some((p) => p.action === 'live')) {
      r.info.push('No live price yet — this variant cannot be sold until a price is confirmed')
    }

    // Purchase cost (optional legacy column)
    const cost = parseMoney(v.purchaseCost)
    if (Number.isNaN(cost)) err('Invalid Purchase Cost — use an amount like 180 or 180.50')
    else if (cost !== null) {
      if (ctx.canManagePricing) r.purchaseCost = cost
      else warn('Purchase Cost ignored: changing costs needs the pricing permission')
    }

    // Opening quantities (optional legacy columns): shown, never posted.
    for (const [k, label] of [
      ['warehouseOpening', 'Warehouse Opening Quantity'],
      ['retailOpening', 'Retail Opening Quantity'],
    ] as const) {
      if (!v[k]) continue
      hasOpeningQuantities = true
      if (!QUANTITY_RE.test(v[k])) warn(`${label} "${v[k]}" is not a valid quantity (it is not imported anyway)`)
    }
  }

  return { fileErrors, rows, hasOpeningQuantities, unknownColumns }
}

// ---------------------------------------------------------------------------
// Summary (preview)
// ---------------------------------------------------------------------------
export interface ImportPreviewSummary {
  rows: number
  ready: number
  withErrors: number
  withWarnings: number
  newProducts: number
  newVariants: number
  existingMatched: number
  livePrices: number
  draftSuggestions: number
  draftRows: number
  missingGstRate: number
  missingHsn: number
  stockNotCreated: number
}

export function summarizeAnalysis(a: ImportAnalysis): ImportPreviewSummary {
  const ready = a.rows.filter((r) => r.errors.length === 0)
  const prices = ready.flatMap((r) => r.prices)
  return {
    rows: a.rows.length,
    ready: ready.length,
    withErrors: a.rows.length - ready.length,
    withWarnings: ready.filter((r) => r.warnings.length > 0).length,
    newProducts: new Set(ready.filter((r) => !r.existingProductId).map((r) => lc(r.values.productCode))).size,
    newVariants: ready.filter((r) => !r.existingVariantId).length,
    existingMatched: ready.filter((r) => r.existingVariantId).length,
    livePrices: prices.filter((p) => p.action === 'live').length,
    draftSuggestions: prices.filter((p) => p.action === 'suggest').length,
    draftRows: ready.filter((r) => r.priceStatus === 'DRAFT').length,
    missingGstRate: ready.filter((r) => r.missingGstRate).length,
    missingHsn: ready.filter((r) => r.missingHsn).length,
    stockNotCreated: a.rows.filter((r) => r.values.stockLocation || r.values.warehouseOpening || r.values.retailOpening).length,
  }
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
  /** Resolved GST rate for new products (explicit, else the HSN default); null = not set. */
  taxRateId: string | null
  /** New variants, plus existing variants whose live price or cost changes. */
  variants: PlannedVariant[]
  suggestions: PlannedSuggestion[]
  /** Existing variants with nothing to change (prices equal, no cost). */
  unchangedLines: number[]
  lines: number[]
}

export interface ImportPlan {
  products: ProductPlan[]
  /** Attribute values to create (for new variants), with the categories they are used in. */
  attributesToCreate: { attribute: AttributeKind; value: string; categoryIds: string[] }[]
  skipped: { line: number; reason: string }[]
}

export function buildImportPlan(analysis: ImportAnalysis, ctx: Pick<ImportContext, 'attributes'>): ImportPlan {
  const attrKeys = new Set(ctx.attributes.map((a) => `${a.attribute}|${lc(a.value)}`))
  const products = new Map<string, ProductPlan>()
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
        taxRateId: r.existingProductId ? null : r.taxRateId,
        variants: [],
        suggestions: [],
        unchangedLines: [],
        lines: [],
      }
      products.set(key, plan)
    }
    plan.lines.push(r.line)

    const livePrices: Partial<Record<PriceTier, number>> = {}
    const notes = [v.variantLabel, v.notes].filter(Boolean).join(' — ') || null
    for (const p of r.prices) {
      if (p.action === 'live') livePrices[p.tier] = p.price
      else if (p.action === 'suggest') plan.suggestions.push({ line: r.line, sku: v.sku, tier: p.tier, price: p.price, notes })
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
    attributesToCreate: [...attrsToCreate.values()].map((a) => ({ attribute: a.attribute, value: a.value, categoryIds: [...a.categoryIds] })),
    skipped,
  }
}
