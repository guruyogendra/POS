/**
 * Executes an ImportPlan against the ERP API. Every write goes through the
 * normal database functions (save_product, suggest_prices, brand/attribute
 * inserts), so RLS and permission checks still apply server-side.
 * Never posts stock; never writes a live price for a suggestion.
 */
import type { AttributeKind, AttributeValue, Brand, PriceTier, ProductDetail, ProductInput, VariantInput } from '@/data/models'

import type { ImportPlan, PlannedVariant, ProductPlan } from './catalog-import'

/** The subset of ErpApi used by the import (structural, so tests can pass a fake). */
export interface ImportApi {
  brands: { save(organizationId: string, input: Omit<Brand, 'id'> & { id?: string }): Promise<string> }
  attributeScopes: { set(organizationId: string, attributeValueId: string, categoryIds: string[]): Promise<void> }
  catalog: {
    saveAttribute(organizationId: string, input: Omit<AttributeValue, 'id'> & { id?: string }): Promise<void>
    listAttributes(): Promise<AttributeValue[]>
    getProduct(id: string, options?: { includeCost?: boolean }): Promise<ProductDetail>
    saveProduct(input: ProductInput): Promise<string>
  }
  priceSuggestions: {
    suggest(items: { variantId: string; tier: PriceTier; price: number; source?: string; notes?: string }[]): Promise<unknown>
  }
}

export interface ImportRunContext {
  organizationId: string
  brands: { id: string; name: string }[]
  units: { id: string; kind: 'meter' | 'piece' }[]
  hsnCodes: { id: string; code: string; defaultTaxRateId: string | null }[]
  canViewCosts: boolean
}

export interface ImportSummary {
  productsCreated: number
  productsUpdated: number
  variantsCreated: number
  variantsUpdated: number
  variantsUnchanged: number
  livePricesSet: number
  suggestionsCreated: number
  brandsCreated: string[]
  attributesCreated: string[]
  skipped: { line: number; reason: string }[]
  failures: { productCode: string; lines: number[]; message: string }[]
}

export const IMPORT_SUGGESTION_SOURCE = 'CSV import'

/** Attribute kinds scoped to the importing category when created (size systems differ per category). */
const CATEGORY_SCOPED_KINDS: AttributeKind[] = ['size', 'dimension']

const lc = (s: string) => s.trim().toLowerCase()
const attrKey = (kind: AttributeKind, value: string) => `${kind}|${lc(value)}`

function variantPayload(v: PlannedVariant, attrIds: Map<string, string>): VariantInput {
  const id = (kind: AttributeKind) => {
    const value = v.attributes[kind]
    return value ? (attrIds.get(attrKey(kind, value)) ?? null) : null
  }
  return {
    sku: v.sku,
    barcode: v.barcode,
    fabricCountId: null,
    colourId: id('colour'),
    widthId: id('width'),
    designId: id('design'),
    qualityId: null,
    sizeId: id('size'),
    fabricId: id('fabric'),
    dimensionId: id('dimension'),
    lengthId: id('length'),
    gsmId: id('gsm'),
    isActive: true,
    purchaseCost: v.purchaseCost,
    retailPrice: v.livePrices.retail ?? null,
    retailMinPrice: null,
    wholesalePrice: v.livePrices.wholesale ?? null,
    wholesaleMinPrice: null,
  }
}

/** Existing variant re-sent unchanged except for the planned live prices / cost. */
function existingVariantPayload(current: ProductDetail['variants'][number], v: PlannedVariant): VariantInput {
  const { purchaseCost: currentCost, ...rest } = current
  const tier = (price: number | undefined, curPrice: number | null, curMin: number | null) =>
    price === undefined ? { price: curPrice, min: curMin } : { price, min: curMin !== null && curMin <= price ? curMin : null }
  const retail = tier(v.livePrices.retail, current.retailPrice, current.retailMinPrice)
  const wholesale = tier(v.livePrices.wholesale, current.wholesalePrice, current.wholesaleMinPrice)
  const costChanged = v.purchaseCost !== undefined && v.purchaseCost !== currentCost
  return {
    ...rest,
    purchaseCost: costChanged ? v.purchaseCost : undefined,
    retailPrice: retail.price,
    retailMinPrice: retail.min,
    wholesalePrice: wholesale.price,
    wholesaleMinPrice: wholesale.min,
  }
}

export async function runImport(api: ImportApi, plan: ImportPlan, ctx: ImportRunContext): Promise<ImportSummary> {
  const summary: ImportSummary = {
    productsCreated: 0,
    productsUpdated: 0,
    variantsCreated: 0,
    variantsUpdated: 0,
    variantsUnchanged: 0,
    livePricesSet: 0,
    suggestionsCreated: 0,
    brandsCreated: [],
    attributesCreated: [],
    skipped: [...plan.skipped],
    failures: [],
  }
  const org = ctx.organizationId

  // 1. Brands
  const brandIds = new Map(ctx.brands.map((b) => [lc(b.name), b.id]))
  for (const b of plan.brandsToCreate) {
    if (brandIds.has(lc(b.name))) continue
    const id = await api.brands.save(org, { name: b.name, sortOrder: 0, isActive: true, categoryIds: b.categoryIds })
    brandIds.set(lc(b.name), id)
    summary.brandsCreated.push(b.name)
  }

  // 2. Attribute values
  for (const a of plan.attributesToCreate) {
    await api.catalog.saveAttribute(org, { attribute: a.attribute, value: a.value, sortOrder: 1000, isActive: true })
    summary.attributesCreated.push(`${a.attribute}: ${a.value}`)
  }
  const attrIds = new Map<string, string>()
  if (plan.products.some((p) => p.variants.some((v) => !v.existingVariantId && Object.keys(v.attributes).length > 0))) {
    for (const a of await api.catalog.listAttributes()) if (!attrIds.has(attrKey(a.attribute, a.value))) attrIds.set(attrKey(a.attribute, a.value), a.id)
  }
  for (const a of plan.attributesToCreate) {
    const id = attrIds.get(attrKey(a.attribute, a.value))
    if (id && CATEGORY_SCOPED_KINDS.includes(a.attribute) && a.categoryIds.length) await api.attributeScopes.set(org, id, a.categoryIds)
  }

  // 3. Products, one at a time (a failure skips only that product)
  for (const p of plan.products) {
    summary.variantsUnchanged += p.unchangedLines.length
    try {
      await importProduct(api, p, ctx, brandIds, attrIds, summary)
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      summary.failures.push({ productCode: p.productCode, lines: p.lines, message })
    }
  }
  return summary
}

async function importProduct(
  api: ImportApi,
  p: ProductPlan,
  ctx: ImportRunContext,
  brandIds: Map<string, string>,
  attrIds: Map<string, string>,
  summary: ImportSummary,
): Promise<void> {
  let productId = p.existingProductId
  const newVariants = p.variants.filter((v) => !v.existingVariantId)
  const changedExisting = p.variants.filter((v) => v.existingVariantId)
  const livePriceCount = p.variants.reduce((s, v) => s + Object.keys(v.livePrices).length, 0)

  if (!productId) {
    const unit = ctx.units.find((u) => u.kind === p.unitKind)
    if (!unit) throw new Error(`No ${p.unitKind} unit is set up`)
    const hsn = p.hsnCode ? ctx.hsnCodes.find((h) => lc(h.code) === lc(p.hsnCode ?? '')) : undefined
    productId = await api.catalog.saveProduct({
      code: p.productCode,
      name: p.name,
      description: null,
      categoryId: p.categoryId,
      brandId: p.brandName ? (brandIds.get(lc(p.brandName)) ?? null) : null,
      unitId: unit.id,
      hsnCodeId: hsn?.id ?? null,
      taxRateId: hsn?.defaultTaxRateId ?? null,
      isActive: true,
      variants: p.variants.map((v) => variantPayload(v, attrIds)),
    })
    summary.productsCreated++
    summary.variantsCreated += p.variants.length
    summary.livePricesSet += livePriceCount
  } else if (p.variants.length > 0) {
    const current = await api.catalog.getProduct(productId, { includeCost: ctx.canViewCosts })
    const byId = new Map(current.variants.map((v) => [v.id, v]))
    const variants: VariantInput[] = []
    for (const v of changedExisting) {
      const cur = byId.get(v.existingVariantId ?? '')
      if (!cur) throw new Error(`Variant ${v.sku} was not found in product ${p.productCode}`)
      variants.push(existingVariantPayload(cur, v))
    }
    for (const v of newVariants) variants.push(variantPayload(v, attrIds))
    // Product details are sent back exactly as stored: import never changes them.
    await api.catalog.saveProduct({
      id: current.id,
      code: current.code,
      name: current.name,
      description: current.description,
      categoryId: current.categoryId,
      brandId: current.brandId,
      unitId: current.unitId,
      hsnCodeId: current.hsnCodeId,
      taxRateId: current.taxRateId,
      isActive: current.isActive,
      variants,
    })
    summary.productsUpdated++
    summary.variantsCreated += newVariants.length
    summary.variantsUpdated += changedExisting.length
    summary.livePricesSet += livePriceCount
  } else if (p.suggestions.length > 0) {
    summary.productsUpdated++
  }

  if (p.suggestions.length > 0) {
    const saved = await api.catalog.getProduct(productId)
    const idBySku = new Map(saved.variants.map((v) => [lc(v.sku), v.id]))
    const items = p.suggestions.map((s) => {
      const variantId = idBySku.get(lc(s.sku))
      if (!variantId) throw new Error(`Saved, but variant ${s.sku} could not be found to record its suggested price`)
      return { variantId, tier: s.tier, price: s.price, source: IMPORT_SUGGESTION_SOURCE, ...(s.notes ? { notes: s.notes } : {}) }
    })
    await api.priceSuggestions.suggest(items)
    summary.suggestionsCreated += items.length
  }
}
