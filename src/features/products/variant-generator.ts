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

const TOKEN_RE = /\{(CODE|SIZE|COLOUR|COLOR|DESIGN)\}/gi

/**
 * When a dimension has more than one selected value but the pattern has no token for it, the SKUs
 * would all collide, so the token is appended automatically.
 */
export function effectivePattern(pattern: string, counts: { sizes: number; colours: number; designs: number }): string {
  let p = pattern.trim() || DEFAULT_SKU_PATTERN
  const has = (re: RegExp) => re.test(p)
  if (counts.sizes > 1 && !has(/\{SIZE\}/i)) p += '-{SIZE}'
  if (counts.colours > 1 && !has(/\{COLOU?R\}/i)) p += '-{COLOUR}'
  if (counts.designs > 1 && !has(/\{DESIGN\}/i)) p += '-{DESIGN}'
  return p
}

export function renderSku(pattern: string, values: { code: string; size: string; colour: string; design: string }): string {
  const rendered = pattern.replace(TOKEN_RE, (_m, token: string) => {
    switch (token.toUpperCase()) {
      case 'CODE':
        return sanitizeSkuPart(values.code)
      case 'SIZE':
        return sanitizeSkuPart(values.size)
      case 'DESIGN':
        return sanitizeSkuPart(values.design)
      default:
        return sanitizeSkuPart(values.colour)
    }
  })
  return sanitizeSku(rendered)
}

const comboKey = (sizeId: string, colourId: string, designId: string) => `${sizeId}|${colourId}|${designId}`

/** Makes `sku` unique against `taken` (case-insensitive) by adding -2, -3, … within the length limit. */
function uniqueSku(sku: string, taken: Set<string>): string {
  if (!taken.has(sku.toLowerCase())) return sku
  for (let n = 2; ; n++) {
    const suffix = `-${n}`
    const candidate = sku.slice(0, SKU_MAX_LENGTH - suffix.length).replace(/[-._/]+$/g, '') + suffix
    if (!taken.has(candidate.toLowerCase())) return candidate
  }
}

export function generateVariants(input: GenerateVariantsInput): GenerateVariantsResult {
  const none: GeneratorValue = { id: '', value: '' }
  const sizes = input.sizes.length ? input.sizes : [none]
  const colours = input.colours.length ? input.colours : [none]
  const designs = input.designs.length ? input.designs : [none]
  if (!input.sizes.length && !input.colours.length && !input.designs.length) return { variants: [], skippedExisting: 0 }

  const pattern = effectivePattern(input.pattern, { sizes: input.sizes.length, colours: input.colours.length, designs: input.designs.length })
  const existingCombos = new Set(input.existing.map((e) => comboKey(e.sizeId, e.colourId, e.designId)))
  const taken = new Set(input.existing.map((e) => e.sku.trim().toLowerCase()).filter(Boolean))
  const variants: GeneratedVariant[] = []
  let skippedExisting = 0

  for (const size of sizes) {
    for (const colour of colours) {
      for (const design of designs) {
        const key = comboKey(size.id, colour.id, design.id)
        if (existingCombos.has(key)) {
          skippedExisting++
          continue
        }
        existingCombos.add(key)
        let sku = renderSku(pattern, { code: input.productCode, size: size.value, colour: colour.value, design: design.value })
        if (!sku) sku = 'SKU'
        sku = uniqueSku(sku, taken)
        taken.add(sku.toLowerCase())
        variants.push({ sku, sizeId: size.id, colourId: colour.id, designId: design.id })
      }
    }
  }
  return { variants, skippedExisting }
}
