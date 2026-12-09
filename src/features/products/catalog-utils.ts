import type { AttributeKind, AttributeScope, AttributeValue, Brand, CatalogItem, Category, PriceTier, TaxRate, UomKind } from '@/data/models'
import { formatPercent } from '@/lib/format'

/** Radix Select cannot use '' as an item value; this sentinel stands for "none". */
export const NONE = '__none__'
export const ALL = '__all__'

export const toSelectValue = (v: string | null | undefined): string => (v ? v : NONE)
export const fromSelectValue = (v: string): string => (v === NONE ? '' : v)

export const ATTRIBUTE_KINDS: readonly AttributeKind[] = ['size', 'colour', 'design', 'fabric', 'width', 'length', 'dimension', 'gsm', 'quality']

export const ATTRIBUTE_LABELS: Record<AttributeKind, string> = {
  colour: 'Colour',
  width: 'Width',
  design: 'Design',
  quality: 'Quality',
  size: 'Size / type',
  fabric: 'Fabric',
  dimension: 'Dimensions',
  length: 'Length',
  gsm: 'GSM',
}

export const TIER_LABELS: Record<PriceTier, string> = { retail: 'Retail', wholesale: 'Wholesale' }

export const UOM_LABELS: Record<UomKind, string> = { meter: 'Meter', piece: 'Piece' }

export const PRODUCT_CODE_RE = /^[A-Za-z0-9._/-]{1,30}$/
export const SKU_RE = /^[A-Za-z0-9._/-]{1,40}$/
export const BARCODE_RE = /^[A-Za-z0-9-]{4,48}$/
/** Non-negative rupee amount with up to 2 decimals. */
export const MONEY_RE = /^\d{1,12}(\.\d{1,2})?$/
/** Non-negative quantity with up to 3 decimals. */
export const QUANTITY_RE = /^\d{1,9}(\.\d{1,3})?$/
/** Percentage with up to 2 decimals. */
export const PERCENT_RE = /^\d{1,3}(\.\d{1,2})?$/
export const INT_RE = /^-?\d{1,6}$/

/** '' → null, otherwise a number (input already validated). */
export const toNumberOrNull = (v: string): number | null => (v.trim() === '' ? null : Number(v))
export const toInputString = (v: number | null | undefined): string => (v === null || v === undefined ? '' : String(v))

/** "Size · Colour · Design · Fabric · …" for a catalogue row. */
export function attributeSummary(
  item: Pick<CatalogItem, 'fabricCount' | 'colour' | 'width' | 'design' | 'quality' | 'size' | 'fabric' | 'dimension' | 'length' | 'gsm'>,
): string {
  const parts = [item.size, item.colour, item.design, item.fabric, item.fabricCount, item.width, item.length, item.dimension, item.gsm, item.quality].filter(
    (p): p is string => Boolean(p),
  )
  return parts.length ? parts.join(' · ') : '—'
}

/** Attributes not shown in their own list column (count, width, length, dimension, GSM, quality). */
export function otherAttributeSummary(item: Pick<CatalogItem, 'fabricCount' | 'width' | 'length' | 'dimension' | 'gsm' | 'quality'>): string {
  const parts = [item.fabricCount, item.width, item.length, item.dimension, item.gsm, item.quality].filter((p): p is string => Boolean(p))
  return parts.length ? parts.join(' · ') : '—'
}

/** Variant field holding each attribute kind's value id. */
export const ATTRIBUTE_FIELDS = {
  size: 'sizeId',
  colour: 'colourId',
  design: 'designId',
  fabric: 'fabricId',
  width: 'widthId',
  length: 'lengthId',
  dimension: 'dimensionId',
  gsm: 'gsmId',
  quality: 'qualityId',
} as const satisfies Record<AttributeKind, string>

/**
 * Attribute values usable in a category: active and either unscoped (no scope rows = all categories)
 * or scoped to it. The currently selected value always stays visible.
 */
export function scopedAttributeValues(
  values: AttributeValue[],
  scopes: AttributeScope[],
  kind: AttributeKind,
  categoryId: string,
  selectedId?: string | null,
): AttributeValue[] {
  const scopedTo = new Map<string, Set<string>>()
  for (const s of scopes) {
    const set = scopedTo.get(s.attributeValueId) ?? new Set<string>()
    set.add(s.categoryId)
    scopedTo.set(s.attributeValueId, set)
  }
  return values.filter((v) => {
    if (v.attribute !== kind) return false
    if (v.id === selectedId) return true
    if (!v.isActive) return false
    const cats = scopedTo.get(v.id)
    return !cats || cats.size === 0 || (categoryId !== '' && cats.has(categoryId))
  })
}

/** Brands offered in the category first, then the rest (each list keeps the brand sort order). */
export function splitBrandsByCategory(brands: Brand[], categoryId: string): { linked: Brand[]; other: Brand[] } {
  const linked = categoryId ? brands.filter((b) => b.categoryIds.includes(categoryId)) : []
  return { linked, other: brands.filter((b) => !linked.includes(b)) }
}

/** "Parent › Child" display names for categories. */
export function categoryLabel(category: Category, all: Category[]): string {
  const parent = category.parentId ? all.find((c) => c.id === category.parentId) : undefined
  return parent ? `${parent.name} › ${category.name}` : category.name
}

export function taxRateLabel(rate: TaxRate): string {
  return `${rate.name} (${formatPercent(rate.ratePercent)})`
}

/** Active options, plus the currently selected one even if it was deactivated later. */
export function selectableOptions<T extends { id: string; isActive: boolean }>(options: T[], selectedId: string | null | undefined): T[] {
  return options.filter((o) => o.isActive || o.id === selectedId)
}

/** "Meter", or "Name (Meter)" when the unit's name differs from its kind. */
export function unitLabel(unit: { name: string; kind: UomKind }): string {
  const kind = UOM_LABELS[unit.kind]
  return unit.name.trim().toLowerCase() === kind.toLowerCase() ? unit.name : `${unit.name} (${kind})`
}

// ---------------------------------------------------------------------------
// GST tax basis of prices (business setting per channel, not per product)
// ---------------------------------------------------------------------------
export type TaxBasisSettings = { retailPricesIncludeTax: boolean; wholesalePricesIncludeTax: boolean } | null | undefined

/** "incl. GST" / "+ GST" for a tier, or null while the settings are unknown (loading / failed). */
export function taxBasisShort(tier: PriceTier, settings: TaxBasisSettings): string | null {
  if (!settings) return null
  const incl = tier === 'retail' ? settings.retailPricesIncludeTax : settings.wholesalePricesIncludeTax
  return incl ? 'incl. GST' : '+ GST'
}

/** "Retail ₹450 · incl. GST" (the basis part is left out while unknown). */
export function priceWithBasis(tier: PriceTier, formattedPrice: string, settings: TaxBasisSettings): string {
  const basis = taxBasisShort(tier, settings)
  return `${TIER_LABELS[tier]} ${formattedPrice}${basis ? ` · ${basis}` : ''}`
}

/** "retail incl. GST / wholesale + GST" — the text used in the import template's Tax Basis column. */
export function taxBasisText(settings: TaxBasisSettings): string | null {
  if (!settings) return null
  return `retail ${taxBasisShort('retail', settings)} / wholesale ${taxBasisShort('wholesale', settings)}`
}

/** One sentence explaining the price basis for both tiers. */
export function taxBasisSentence(settings: TaxBasisSettings): string {
  if (!settings) return 'GST basis of prices not loaded yet (it is set per channel in Settings → GST).'
  const part = (tier: PriceTier) =>
    taxBasisShort(tier, settings) === 'incl. GST' ? `${TIER_LABELS[tier].toLowerCase()} prices include GST` : `${TIER_LABELS[tier].toLowerCase()} prices are before GST (GST is added on the bill)`
  const s = `${part('retail')}; ${part('wholesale')}.`
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** HSN codes are 4, 6 or 8 digits. */
export const HSN_RE = /^(\d{4}|\d{6}|\d{8})$/
