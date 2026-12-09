import type { CatalogItem } from '@/data/models'

import { toCsv } from './csv'

export const EXPORT_COLUMNS = [
  'Product Name',
  'Product Code',
  'Category',
  'Brand',
  'Unit',
  'SKU',
  'Barcode',
  'Size',
  'Colour',
  'Design',
  'Fabric',
  'Width',
  'Length',
  'Dimension',
  'GSM',
  'Retail Price',
  'Wholesale Price',
  'Status',
] as const

const money = (v: number | null) => (v === null ? '' : v.toFixed(2))

/** CSV text (with BOM so Excel reads UTF-8) for the given catalogue rows. */
export function catalogToCsv(items: CatalogItem[]): string {
  const rows = items.map((i) => [
    i.productName,
    i.productCode,
    i.categoryName,
    i.brandName,
    i.uom,
    i.sku,
    i.barcode,
    i.size,
    i.colour,
    i.design,
    i.fabric,
    i.width,
    i.length,
    i.dimension,
    i.gsm,
    money(i.retailPrice),
    money(i.wholesalePrice),
    i.isActive ? 'Active' : 'Inactive',
  ])
  return '﻿' + toCsv([[...EXPORT_COLUMNS], ...rows])
}

/** Triggers a client-side download of `text` (no server round trip). */
export function downloadText(filename: string, text: string, mime = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type: mime }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
