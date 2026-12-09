import { describe, expect, it } from 'vitest'

import type { CatalogItem } from '@/data/models'

import { catalogToCsv, EXPORT_COLUMNS } from './catalog-export'
import { parseCsv } from './csv'

// Synthetic test data — NOT real business prices.
const item: CatalogItem = {
  variantId: 'v1',
  productId: 'p1',
  sku: 'VST-M',
  barcode: null,
  productCode: 'VST',
  productName: 'Test vest, ribbed',
  categoryId: 'c1',
  categoryName: 'Vests',
  uom: 'piece',
  hsnCode: null,
  gstRatePercent: 5,
  fabricCount: null,
  colour: 'White',
  width: null,
  design: null,
  quality: null,
  brandId: 'b1',
  brandName: 'Brand',
  size: 'M',
  fabric: 'Cotton',
  dimension: null,
  length: null,
  gsm: null,
  retailPrice: 120,
  retailMinPrice: null,
  wholesalePrice: null,
  wholesaleMinPrice: null,
  isActive: true,
  stockQuantity: 0,
  rollCount: 0,
  retailQuantity: 0,
  warehouseQuantity: 0,
}

describe('catalogToCsv', () => {
  it('writes the header and one row per variant, quoting where needed', () => {
    const rows = parseCsv(catalogToCsv([item]))
    expect(rows[0]).toEqual([...EXPORT_COLUMNS])
    expect(rows[1]).toEqual([
      'Test vest, ribbed',
      'VST',
      'Vests',
      'Brand',
      'piece',
      'VST-M',
      '',
      'M',
      'White',
      '',
      'Cotton',
      '',
      '',
      '',
      '',
      '120.00',
      '',
      'Active',
    ])
  })
})
