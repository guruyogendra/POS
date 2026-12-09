import type { AttributeKind } from '@/data/models'

/**
 * Pure logic for "Generate variants": sizes × colours (× designs) → SKU rows.
 * No React, no API — unit-tested in variant-generator.test.ts.
 */

export interface GeneratorValue {
  id: string
  value: string
}

export interface ExistingVariantKey {
  sku: string
  sizeId: string
  colourId: string
  designId: string
}

export interface GenerateVariantsInput {
  productCode: string
  /** Tokens: {CODE} {SIZE} {COLOUR} (or {COLOR}) {DESIGN}. */
  pattern: string
  sizes: GeneratorValue[]
  colours: GeneratorValue[]
  designs: GeneratorValue[]
  /** Variants already in the form (or product); their combinations are skipped and their SKUs are reserved. */
  existing: ExistingVariantKey[]
}

export interface GeneratedVariant {
  sku: string
  sizeId: string
  colourId: string
  designId: string
}

export interface GenerateVariantsResult {
  variants: GeneratedVariant[]
  /** Combinations that already exist and were not added again. */
  skippedExisting: number
}

export const DEFAULT_SKU_PATTERN = '{CODE}-{SIZE}-{COLOUR}'
export const SKU_MAX_LENGTH = 40

/** Keeps only SKU-safe characters ([A-Za-z0-9._/-]); spaces become '-', runs of '-' collapse. */
export function sanitizeSkuPart(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^A-Za-z0-9._/-]/g, '')
    .replace(/-{2,}/g, '-')
}

/** Sanitises a whole SKU and trims separators left at the ends by empty tokens. */
export function sanitizeSku(raw: string): string {
  return sanitizeSkuPart(raw)
    .replace(/^[-._/]+|[-._/]+$/g, '')
    .slice(0, SKU_MAX_LENGTH)
    .replace(/[-._/]+$/g, '')
}

/** Attribute kinds usable as generator axes, with their SKU-pattern token. */
export const AXIS_TOKENS: Record<AttributeKind, string> = {
  size: 'SIZE',
  colour: 'COLOUR',
  design: 'DESIGN',
  fabric: 'FABRIC',
  width: 'WIDTH',
  length: 'LENGTH',
  dimension: 'DIMENSION',
  gsm: 'GSM',
  quality: 'QUALITY',
}

const TOKEN_RE = /\{(CODE|SIZE|COLOUR|COLOR|DESIGN|FABRIC|WIDTH|LENGTH|DIMENSIONS?|GSM|QUALITY)\}/gi

const tokenKind = (token: string): AttributeKind | 'code' => {
  const t = token.toUpperCase()
  if (t === 'CODE') return 'code'
  if (t === 'COLOR') return 'colour'
  if (t === 'DIMENSIONS') return 'dimension'
  return (Object.entries(AXIS_TOKENS).find(([, v]) => v === t)?.[0] ?? 'size') as AttributeKind
}
const hasToken = (pattern: string, kind: AttributeKind) =>
  kind === 'colour' ? /\{COLOU?R\}/i.test(pattern) : kind === 'dimension' ? /\{DIMENSIONS?\}/i.test(pattern) : pattern.toUpperCase().includes(`{${AXIS_TOKENS[kind]}}`)

/** Default SKU pattern for a set of axes: {CODE} plus the first two axis tokens. */
export function defaultPatternFor(kinds: AttributeKind[]): string {
  return ['{CODE}', ...kinds.slice(0, 2).map((k) => `{${AXIS_TOKENS[k]}}`)].join('-')
}

/**
 * When an axis has more than one selected value but the pattern has no token for it, the SKUs
 * would all collide, so the token is appended automatically.
 */
export function effectiveAxesPattern(pattern: string, axes: { kind: AttributeKind; count: number }[]): string {
  let p = pattern.trim() || DEFAULT_SKU_PATTERN
  for (const a of axes) if (a.count > 1 && !hasToken(p, a.kind)) p += `-{${AXIS_TOKENS[a.kind]}}`
  return p
}

/** Legacy size/colour/design form of effectiveAxesPattern. */
export function effectivePattern(pattern: string, counts: { sizes: number; colours: number; designs: number }): string {
  return effectiveAxesPattern(pattern, [
    { kind: 'size', count: counts.sizes },
    { kind: 'colour', count: counts.colours },
    { kind: 'design', count: counts.designs },
  ])
}

export function renderAxesSku(pattern: string, code: string, values: Partial<Record<AttributeKind, string>>): string {
  const rendered = pattern.replace(TOKEN_RE, (_m, token: string) => {
    const kind = tokenKind(token)
    return sanitizeSkuPart(kind === 'code' ? code : (values[kind] ?? ''))
  })
  return sanitizeSku(rendered)
}

export function renderSku(pattern: string, values: { code: string; size: string; colour: string; design: string }): string {
  return renderAxesSku(pattern, values.code, { size: values.size, colour: values.colour, design: values.design })
}

/** Makes `sku` unique against `taken` (case-insensitive) by adding -2, -3, … within the length limit. */
function uniqueSku(sku: string, taken: Set<string>): string {
  if (!taken.has(sku.toLowerCase())) return sku
  for (let n = 2; ; n++) {
    const suffix = `-${n}`
    const candidate = sku.slice(0, SKU_MAX_LENGTH - suffix.length).replace(/[-._/]+$/g, '') + suffix
    if (!taken.has(candidate.toLowerCase())) return candidate
  }
}

export interface GeneratorAxis {
  kind: AttributeKind
  values: GeneratorValue[]
}

export interface GenerateByAxesInput {
  productCode: string
  pattern: string
  /** Axes in order (e.g. length × colour × design for dhotis). Duplicate kinds are not allowed. */
  axes: GeneratorAxis[]
  /** Variants already in the form: attribute value ids by kind ('' = none). */
  existing: { sku: string; ids: Partial<Record<AttributeKind, string>> }[]
}

export interface GeneratedAxesVariant {
  sku: string
  /** Value id per axis kind ('' when the axis had no selection). */
  ids: Partial<Record<AttributeKind, string>>
}

/** Every combination of the selected axis values, skipping combinations already present. */
export function generateVariantsByAxes(input: GenerateByAxesInput): { variants: GeneratedAxesVariant[]; skippedExisting: number } {
  const used = input.axes.filter((a) => a.values.length > 0)
  if (used.length === 0) return { variants: [], skippedExisting: 0 }
  const kinds = input.axes.map((a) => a.kind)
  const key = (ids: Partial<Record<AttributeKind, string>>) => kinds.map((k) => ids[k] ?? '').join('|')
  const pattern = effectiveAxesPattern(
    input.pattern,
    input.axes.map((a) => ({ kind: a.kind, count: a.values.length })),
  )
  const existingCombos = new Set(input.existing.map((e) => key(e.ids)))
  const taken = new Set(input.existing.map((e) => e.sku.trim().toLowerCase()).filter(Boolean))
  const variants: GeneratedAxesVariant[] = []
  let skippedExisting = 0

  // Cartesian product in axis order (first axis varies slowest).
  let combos: { ids: Partial<Record<AttributeKind, string>>; values: Partial<Record<AttributeKind, string>> }[] = [{ ids: {}, values: {} }]
  for (const axis of input.axes) {
    const vals = axis.values.length ? axis.values : [{ id: '', value: '' }]
    combos = combos.flatMap((c) => vals.map((v) => ({ ids: { ...c.ids, [axis.kind]: v.id }, values: { ...c.values, [axis.kind]: v.value } })))
  }
  for (const c of combos) {
    const k = key(c.ids)
    if (existingCombos.has(k)) {
      skippedExisting++
      continue
    }
    existingCombos.add(k)
    let sku = renderAxesSku(pattern, input.productCode, c.values) || 'SKU'
    sku = uniqueSku(sku, taken)
    taken.add(sku.toLowerCase())
    variants.push({ sku, ids: c.ids })
  }
  return { variants, skippedExisting }
}

/** Size × colour × design form of generateVariantsByAxes (kept for existing callers/tests). */
export function generateVariants(input: GenerateVariantsInput): GenerateVariantsResult {
  const r = generateVariantsByAxes({
    productCode: input.productCode,
    pattern: input.pattern,
    axes: [
      { kind: 'size', values: input.sizes },
      { kind: 'colour', values: input.colours },
      { kind: 'design', values: input.designs },
    ],
    existing: input.existing.map((e) => ({ sku: e.sku, ids: { size: e.sizeId, colour: e.colourId, design: e.designId } })),
  })
  return {
    variants: r.variants.map((v) => ({ sku: v.sku, sizeId: v.ids.size ?? '', colourId: v.ids.colour ?? '', designId: v.ids.design ?? '' })),
    skippedExisting: r.skippedExisting,
  }
}
