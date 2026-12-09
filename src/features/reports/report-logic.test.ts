import { describe, expect, it } from 'vitest'

import type { InTransitRow, InventoryPositionRow, StockTransfer } from '@/data/models'

import {
  formatMonth,
  groupStock,
  groupTransfersByMonth,
  hasReplenishmentRequestInMonth,
  isReplenishmentDue,
  stockSummary,
  sumMovements,
  toCsv,
  valuation,
} from './report-logic'

function pos(p: Partial<InventoryPositionRow>): InventoryPositionRow {
  return {
    variantId: 'v1',
    warehouseId: 'w-godown',
    locationName: 'Godown',
    locationType: 'warehouse',
    uom: 'meter',
    quantity: 0,
    rollCount: null,
    sku: 'SKU',
    productId: 'p1',
    productName: 'Cotton',
    categoryId: 'c1',
    categoryName: 'Fabric',
    brandId: null,
    brandName: null,
    size: null,
    colour: null,
    design: null,
    retailPrice: null,
    wholesalePrice: null,
    unitCost: null,
    stockValue: null,
    ...p,
  }
}

function transfer(t: Partial<StockTransfer>): StockTransfer {
  return {
    id: 't',
    transferNumber: 'TR-1',
    status: 'received',
    transferDate: '2026-12-05',
    notes: null,
    fromWarehouseId: 'w-godown',
    fromName: 'Godown',
    fromType: 'warehouse',
    toWarehouseId: 'w-shop',
    toName: 'Shop',
    toType: 'retail',
    requestedByName: null,
    requestedAt: '2026-12-05T10:00:00+05:30',
    approvedByName: null,
    approvedAt: null,
    dispatchedByName: null,
    dispatchedAt: null,
    receivedByName: null,
    receivedAt: null,
    closedAt: null,
    closeReason: null,
    itemCount: 1,
    totalMeters: 0,
    totalPieces: 0,
    createdAt: '2026-12-05T10:00:00+05:30',
    ...t,
  }
}

const rows: InventoryPositionRow[] = [
  pos({ variantId: 'v1', uom: 'meter', quantity: 10.1, locationType: 'warehouse' }),
  pos({ variantId: 'v1', uom: 'meter', quantity: 0.2, locationType: 'retail', warehouseId: 'w-shop', locationName: 'Shop' }),
  pos({ variantId: 'v2', productId: 'p2', productName: 'Shirt', uom: 'piece', quantity: 5, size: 'M', brandId: 'b1', brandName: 'Acme' }),
  pos({ variantId: 'v3', productId: 'p2', productName: 'Shirt', uom: 'piece', quantity: 3, size: 'L', brandId: 'b1', brandName: 'Acme', locationType: 'retail', warehouseId: 'w-shop', locationName: 'Shop' }),
]

describe('stockSummary', () => {
  it('keeps meters and pieces separate and splits retail vs warehouse', () => {
    const s = stockSummary(rows)
    expect(s.total).toEqual({ meters: 10.3, pieces: 8 }) // exact: no 10.299999
    expect(s.warehouse).toEqual({ meters: 10.1, pieces: 5 })
    expect(s.retail).toEqual({ meters: 0.2, pieces: 3 })
    expect(s.locations.map((l) => l.type)).toEqual(['warehouse', 'retail'])
  })

  it('counts in-transit rolls as meters and roll-less items as pieces', () => {
    const transit: InTransitRow[] = [
      { transferId: 't1', transferNumber: 'TR-1', fromWarehouseId: 'a', toWarehouseId: 'b', variantId: 'vx', rollId: 'r1', quantity: 25.5, dispatchedAt: null },
      { transferId: 't1', transferNumber: 'TR-1', fromWarehouseId: 'a', toWarehouseId: 'b', variantId: 'vy', rollId: null, quantity: 4, dispatchedAt: null },
      // known variant: unit comes from the position rows
      { transferId: 't2', transferNumber: 'TR-2', fromWarehouseId: 'a', toWarehouseId: 'b', variantId: 'v2', rollId: null, quantity: 2, dispatchedAt: null },
    ]
    const s = stockSummary(rows, transit)
    expect(s.inTransit).toEqual({ meters: 25.5, pieces: 6 })
    expect(s.inTransitTransfers).toBe(2)
  })
})

describe('groupStock', () => {
  it('groups by product with retail/warehouse columns per unit', () => {
    const g = groupStock(rows, 'product')
    expect(g).toHaveLength(2)
    const cotton = g.find((r) => r.label === 'Cotton')!
    expect(cotton.retail).toEqual({ meters: 0.2, pieces: 0 })
    expect(cotton.warehouse).toEqual({ meters: 10.1, pieces: 0 })
    const shirt = g.find((r) => r.label === 'Shirt')!
    expect(shirt.retail).toEqual({ meters: 0, pieces: 3 })
    expect(shirt.warehouse).toEqual({ meters: 0, pieces: 5 })
    expect(shirt.total).toEqual({ meters: 0, pieces: 8 })
  })

  it('never sums meters into pieces in a mixed group', () => {
    const g = groupStock(rows, 'category')
    expect(g).toHaveLength(1)
    expect(g[0]!.total).toEqual({ meters: 10.3, pieces: 8 })
  })

  it('puts "No brand" / "No size" last', () => {
    expect(groupStock(rows, 'brand').map((r) => r.label)).toEqual(['Acme', 'No brand'])
    expect(groupStock(rows, 'size').map((r) => r.label)).toEqual(['L', 'M', 'No size'])
  })
})

describe('groupTransfersByMonth', () => {
  it('groups received and open transfers per month, newest first, ignoring rejected/cancelled', () => {
    const list = [
      transfer({ id: '1', transferDate: '2026-11-03', totalMeters: 40.5 }),
      transfer({ id: '2', transferDate: '2026-11-20', totalPieces: 12 }),
      transfer({ id: '3', transferDate: '2026-11-21', totalPieces: 2, fromType: 'retail', toType: 'warehouse' }),
      transfer({ id: '4', transferDate: '2026-12-01', status: 'approved', totalMeters: 10 }),
      transfer({ id: '5', transferDate: '2026-12-02', status: 'rejected', totalMeters: 99 }),
      transfer({ id: '6', transferDate: '2026-12-02', status: 'cancelled', totalPieces: 99 }),
    ]
    const m = groupTransfersByMonth(list)
    expect(m.map((r) => r.month)).toEqual(['2026-12', '2026-11'])
    expect(m[0]).toMatchObject({ receivedCount: 0, openCount: 1, openQuantity: { meters: 10, pieces: 0 } })
    expect(m[1]).toMatchObject({
      receivedCount: 3,
      receivedToRetail: { meters: 40.5, pieces: 12 },
      receivedOther: { meters: 0, pieces: 2 },
      openCount: 0,
    })
  })

  it('formats months', () => {
    expect(formatMonth('2026-12')).toMatch(/Dec/)
  })
})

describe('replenishment reminder', () => {
  const requested = transfer({ status: 'requested', requestedAt: '2026-12-02T09:00:00+05:30' })
  it('detects a warehouse → retail request this month', () => {
    expect(hasReplenishmentRequestInMonth([requested], '2026-12')).toBe(true)
    expect(hasReplenishmentRequestInMonth([requested], '2026-11')).toBe(false)
    expect(hasReplenishmentRequestInMonth([{ ...requested, toType: 'warehouse' }], '2026-12')).toBe(false)
    expect(hasReplenishmentRequestInMonth([{ ...requested, status: 'cancelled' }], '2026-12')).toBe(false)
  })
  it('is due only on/after the day and when nothing was requested', () => {
    expect(isReplenishmentDue(null, '2026-12-20', [])).toBe(false)
    expect(isReplenishmentDue(10, '2026-12-09', [])).toBe(false)
    expect(isReplenishmentDue(10, '2026-12-10', [])).toBe(true)
    expect(isReplenishmentDue(10, '2026-12-25', [requested])).toBe(false)
  })
})

describe('sumMovements', () => {
  it('sums signed deltas per unit', () => {
    expect(
      sumMovements([
        { uom: 'meter', delta: -1.25 },
        { uom: 'meter', delta: 0.05 },
        { uom: 'piece', delta: -2 },
      ]),
    ).toEqual({ meters: -1.2, pieces: -2 })
  })
})

describe('valuation', () => {
  const costed = [
    pos({ quantity: 10, unitCost: 120, stockValue: 1200, categoryId: 'c1', categoryName: 'Fabric' }),
    pos({ quantity: 2.5, unitCost: 99.99, stockValue: null, categoryId: 'c1', categoryName: 'Fabric', warehouseId: 'w-shop', locationName: 'Shop', locationType: 'retail' }),
    pos({ uom: 'piece', quantity: 4, unitCost: null, categoryId: 'c2', categoryName: 'Shirts' }),
    pos({ uom: 'piece', quantity: 0, unitCost: null, categoryId: 'c2', categoryName: 'Shirts' }),
  ]

  it('values only items with a recorded cost and never estimates missing costs', () => {
    const v = valuation(costed, 'category')
    // 1200 + round(2.5 × 99.99 = 249.975 → 249.98)
    expect(v.totalValue).toBe(1449.98)
    expect(v.costedLines).toBe(2)
    expect(v.uncostedLines).toBe(1) // zero-quantity line ignored
    expect(v.uncostedQuantity).toEqual({ meters: 0, pieces: 4 })
    const shirts = v.groups.find((g) => g.label === 'Shirts')!
    expect(shirts.value).toBe(0)
    expect(shirts.uncostedLines).toBe(1)
    expect(shirts.costedQuantity).toEqual({ meters: 0, pieces: 0 })
  })

  it('groups by location with type label', () => {
    const v = valuation(costed, 'location')
    expect(v.groups.map((g) => g.label)).toContain('Shop (Retail)')
    expect(v.groups.find((g) => g.label === 'Shop (Retail)')!.value).toBe(249.98)
  })

  it('reports nothing valued when no costs are set', () => {
    const v = valuation([pos({ quantity: 5 })], 'brand')
    expect(v.totalValue).toBe(0)
    expect(v.uncostedLines).toBe(1)
    expect(v.groups[0]!.label).toBe('No brand')
  })
})

describe('toCsv', () => {
  it('escapes quotes, commas, newlines and formula prefixes', () => {
    expect(toCsv(['a', 'b'], [['x,y', 'say "hi"'], ['=SUM(A1)', null], [-5, 'line\nbreak']])).toBe(
      'a,b\r\n"x,y","say ""hi"""\r\n\'=SUM(A1),\r\n-5,"line\nbreak"',
    )
  })
})
