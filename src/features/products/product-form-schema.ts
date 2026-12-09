import { z } from 'zod'

import type { ProductDetail, ProductInput } from '@/data/models'

import { BARCODE_RE, MONEY_RE, PRODUCT_CODE_RE, SKU_RE, toInputString, toNumberOrNull } from './catalog-utils'

const money = z
  .string()
  .trim()
  .refine((v) => v === '' || MONEY_RE.test(v), { error: 'Enter an amount of 0 or more, up to 2 decimals' })

const optionalId = z.string()

export const variantSchema = z
  .object({
    /** Existing variant id (named variantId so it does not clash with useFieldArray's own `id`). */
    variantId: z.string().optional(),
    sku: z.string().trim().regex(SKU_RE, { error: '1–40 characters: letters, digits, . _ / -' }),
    barcode: z
      .string()
      .trim()
      .refine((v) => v === '' || BARCODE_RE.test(v), { error: '4–48 characters: letters, digits and -' }),
    fabricCountId: optionalId,
    colourId: optionalId,
    widthId: optionalId,
    designId: optionalId,
    qualityId: optionalId,
    isActive: z.boolean(),
    retailPrice: money,
    retailMinPrice: money,
    wholesalePrice: money,
    wholesaleMinPrice: money,
  })
  .superRefine((v, ctx) => {
    const tiers = [
      ['retailPrice', 'retailMinPrice'],
      ['wholesalePrice', 'wholesaleMinPrice'],
    ] as const
    for (const [priceKey, minKey] of tiers) {
      const price = v[priceKey]
      const min = v[minKey]
      if (min === '' || !MONEY_RE.test(min)) continue
      if (price === '') {
        ctx.addIssue({ code: 'custom', path: [minKey], message: 'Set the price before a minimum price' })
      } else if (MONEY_RE.test(price) && Number(min) > Number(price)) {
        ctx.addIssue({ code: 'custom', path: [minKey], message: 'Minimum price cannot exceed the price' })
      }
    }
  })

export const productSchema = z
  .object({
    code: z.string().trim().regex(PRODUCT_CODE_RE, { error: '1–30 characters: letters, digits, . _ / -' }),
    name: z.string().trim().min(1, { error: 'Name is required' }).max(160, { error: 'At most 160 characters' }),
    description: z.string().max(4000, { error: 'At most 4000 characters' }),
    categoryId: z.string().min(1, { error: 'Choose a category' }),
    unitId: z.string().min(1, { error: 'Choose a unit' }),
    hsnCodeId: optionalId,
    taxRateId: optionalId,
    isActive: z.boolean(),
    variants: z.array(variantSchema).min(1, { error: 'Add at least one variant' }),
  })
  .superRefine((p, ctx) => {
    const seenSku = new Map<string, number>()
    const seenBarcode = new Map<string, number>()
    const seenCombo = new Set<string>()
    p.variants.forEach((v, i) => {
      const combo = [v.fabricCountId, v.colourId, v.widthId, v.designId, v.qualityId].join('|')
      if (seenCombo.has(combo))
        ctx.addIssue({
          code: 'custom',
          path: ['variants', i, 'fabricCountId'],
          message: 'Another variant already has this exact count / colour / width / design / quality combination',
        })
      else seenCombo.add(combo)
      const sku = v.sku.trim().toLowerCase()
      if (sku) {
        if (seenSku.has(sku)) ctx.addIssue({ code: 'custom', path: ['variants', i, 'sku'], message: 'SKU is repeated in this product' })
        else seenSku.set(sku, i)
      }
      const barcode = v.barcode.trim().toLowerCase()
      if (barcode) {
        if (seenBarcode.has(barcode))
          ctx.addIssue({ code: 'custom', path: ['variants', i, 'barcode'], message: 'Barcode is repeated in this product' })
        else seenBarcode.set(barcode, i)
      }
    })
  })

export type ProductFormValues = z.infer<typeof productSchema>
export type VariantFormValues = z.infer<typeof variantSchema>

export const emptyVariant = (): VariantFormValues => ({
  sku: '',
  barcode: '',
  fabricCountId: '',
  colourId: '',
  widthId: '',
  designId: '',
  qualityId: '',
  isActive: true,
  retailPrice: '',
  retailMinPrice: '',
  wholesalePrice: '',
  wholesaleMinPrice: '',
})

export const emptyProduct = (): ProductFormValues => ({
  code: '',
  name: '',
  description: '',
  categoryId: '',
  unitId: '',
  hsnCodeId: '',
  taxRateId: '',
  isActive: true,
  variants: [emptyVariant()],
})

export function productToFormValues(p: ProductDetail): ProductFormValues {
  return {
    code: p.code,
    name: p.name,
    description: p.description ?? '',
    categoryId: p.categoryId,
    unitId: p.unitId,
    hsnCodeId: p.hsnCodeId ?? '',
    taxRateId: p.taxRateId ?? '',
    isActive: p.isActive,
    variants: p.variants.map((v) => ({
      variantId: v.id,
      sku: v.sku,
      barcode: v.barcode ?? '',
      fabricCountId: v.fabricCountId ?? '',
      colourId: v.colourId ?? '',
      widthId: v.widthId ?? '',
      designId: v.designId ?? '',
      qualityId: v.qualityId ?? '',
      isActive: v.isActive,
      retailPrice: toInputString(v.retailPrice),
      retailMinPrice: toInputString(v.retailMinPrice),
      wholesalePrice: toInputString(v.wholesalePrice),
      wholesaleMinPrice: toInputString(v.wholesaleMinPrice),
    })),
  }
}

const idOrNull = (v: string): string | null => (v ? v : null)

export function formValuesToInput(values: ProductFormValues, productId: string | undefined): ProductInput {
  return {
    id: productId,
    code: values.code.trim(),
    name: values.name.trim(),
    description: values.description.trim() || null,
    categoryId: values.categoryId,
    brandId: null,
    unitId: values.unitId,
    hsnCodeId: idOrNull(values.hsnCodeId),
    taxRateId: idOrNull(values.taxRateId),
    isActive: values.isActive,
    variants: values.variants.map((v) => ({
      id: v.variantId || undefined,
      sku: v.sku.trim(),
      barcode: v.barcode.trim() || null,
      fabricCountId: idOrNull(v.fabricCountId),
      colourId: idOrNull(v.colourId),
      widthId: idOrNull(v.widthId),
      designId: idOrNull(v.designId),
      qualityId: idOrNull(v.qualityId),
      sizeId: null,
      fabricId: null,
      dimensionId: null,
      lengthId: null,
      gsmId: null,
      isActive: v.isActive,
      retailPrice: toNumberOrNull(v.retailPrice),
      retailMinPrice: toNumberOrNull(v.retailMinPrice),
      wholesalePrice: toNumberOrNull(v.wholesalePrice),
      wholesaleMinPrice: toNumberOrNull(v.wholesaleMinPrice),
    })),
  }
}
