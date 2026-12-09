import { describe, expect, it } from 'vitest'

import type { LowStockRow, StockTransfer } from '@/data/models'

import {
  buildReplenishmentDrafts,
  defaultReplenishmentSource,
  filterByMonth,
  hasAnyAction,
  isUsualDirection,
  monthRange,
  shortfallOf,
  transferActions,
  transferTimeline,
} from './transfers'

const t = (over: Partial<StockTransfer> = {}): StockTransfer => ({
  id: 't1',
  transferNumber: 'TR-1',
  status: 'requested',
  transferDate: '2026-12-09',
  notes: null,
  fromWarehouseId: 'G',
  fromName: 'Godown',
  fromType: 'warehouse',
  toWarehouseId: 'S',
  toName: 'Shop',
  toType: 'retail',
  requestedByName: 'Wanda',
  requestedAt: '2026-12-09T05:00:00Z',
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
  totalPieces: 20,
  createdAt: '2026-12-09T05:00:00Z',
  ...over,
})

const owner = { canApprove: true, canTransfer: true }
const staff = { canApprove: false, canTransfer: true }
const cashier = { canApprove: false, canTransfer: false }

describe('transferActions', () => {
  it('requested: approver can approve/reject/cancel; staff can only cancel', () => {
    expect(transferActions(t(), owner)).toEqual({ approve: true, reject: true, dispatch: false, receive: false, cancel: true })
    expect(transferActions(t(), staff)).toEqual({ approve: false, reject: false, dispatch: false, receive: false, cancel: true })
  })
  it('approved: dispatch for inventory.transfer; reject still possible for approvers', () => {
    const a = transferActions(t({ status: 'approved' }), owner)
    expect(a).toEqual({ approve: false, reject: true, dispatch: true, receive: false, cancel: true })
    expect(transferActions(t({ status: 'approved' }), staff).dispatch).toBe(true)
  })
  it('dispatched: only receive, no cancel', () => {
    expect(transferActions(t({ status: 'dispatched' }), staff)).toEqual({ approve: false, reject: false, dispatch: false, receive: true, cancel: false })
  })
  it('closed statuses offer nothing', () => {
    for (const status of ['received', 'rejected', 'cancelled'] as const) {
      expect(hasAnyAction(transferActions(t({ status }), owner))).toBe(false)
    }
  })
  it('users without transfer rights get nothing', () => {
    for (const status of ['requested', 'approved', 'dispatched'] as const) {
      expect(hasAnyAction(transferActions(t({ status }), cashier))).toBe(false)
    }
  })
  it('respects location access', () => {
    const onlyShop = new Set(['S'])
    expect(transferActions(t({ status: 'approved' }), { ...staff, accessibleIds: onlyShop }).dispatch).toBe(false)
    expect(transferActions(t({ status: 'dispatched' }), { ...staff, accessibleIds: onlyShop }).receive).toBe(true)
    expect(transferActions(t(), { ...owner, accessibleIds: onlyShop }).approve).toBe(false)
  })
})

describe('direction and months', () => {
  it('warehouse → retail is the usual direction', () => {
    expect(isUsualDirection('warehouse', 'retail')).toBe(true)
    expect(isUsualDirection('retail', 'warehouse')).toBe(false)
    expect(isUsualDirection('warehouse', 'warehouse')).toBe(false)
    expect(isUsualDirection(null, 'retail')).toBe(false)
  })
  it('monthRange handles December and invalid input', () => {
    expect(monthRange('2026-12')).toEqual({ since: '2026-12-01', until: '2027-01-01' })
    expect(monthRange('2026-02')).toEqual({ since: '2026-02-01', until: '2026-03-01' })
    expect(monthRange('')).toBeNull()
    expect(monthRange('2026-13')).toBeNull()
  })
  it('filterByMonth keeps only that month', () => {
    const rows = [t({ id: 'a', transferDate: '2026-11-30' }), t({ id: 'b', transferDate: '2026-12-01' }), t({ id: 'c', transferDate: '2027-01-01' })]
    expect(filterByMonth(rows, '2026-12').map((r) => r.id)).toEqual(['b'])
    expect(filterByMonth(rows, '')).toHaveLength(3)
  })
})

describe('transferTimeline', () => {
  it('lists the four workflow steps with completion', () => {
    const steps = transferTimeline(t({ status: 'dispatched', approvedAt: 'x', approvedByName: 'Mo', dispatchedAt: 'y', dispatchedByName: 'Wanda' }))
    expect(steps.map((s) => [s.key, s.done, s.by])).toEqual([
      ['requested', true, 'Wanda'],
      ['approved', true, 'Mo'],
      ['dispatched', true, 'Wanda'],
      ['received', false, null],
    ])
  })
  it('ends with the closing step for rejected transfers', () => {
    const steps = transferTimeline(t({ status: 'rejected', closedAt: 'z', closeReason: 'Not needed' }))
    expect(steps.map((s) => s.key)).toEqual(['requested', 'rejected'])
    expect(steps[1]!.note).toBe('Not needed')
  })
})

const low = (over: Partial<LowStockRow>): LowStockRow => ({
  variantId: 'v1',
  warehouseId: 'S',
  locationName: 'Shop',
  locationType: 'retail',
  sku: 'TWL',
  productName: 'Towel',
  brandName: null,
  categoryName: 'Towels',
  size: null,
  uom: 'piece',
  minQuantity: 40,
  quantity: 12,
  ...over,
})

describe('replenishment drafts', () => {
  it('shortfall is minimum minus stock, never negative', () => {
    expect(shortfallOf({ minQuantity: 40, quantity: 12 })).toBe(28)
    expect(shortfallOf({ minQuantity: 5, quantity: 9 })).toBe(0)
    expect(shortfallOf({ minQuantity: 1.2, quantity: 0.1 })).toBe(1.1)
  })
  it('groups retail piece rows by location and rounds up', () => {
    const drafts = buildReplenishmentDrafts([
      low({}),
      low({ variantId: 'v2', sku: 'DHT', productName: 'Dhoti', minQuantity: 10.5, quantity: 3 }),
      low({ variantId: 'v3', uom: 'meter', sku: 'COT' }),
      low({ warehouseId: 'S2', locationName: 'Shop 2', variantId: 'v1' }),
      low({ warehouseId: 'G', locationType: 'warehouse', locationName: 'Godown' }),
    ])
    expect(drafts).toHaveLength(2)
    expect(drafts[0]).toEqual({
      toWarehouseId: 'S',
      toName: 'Shop',
      items: [
        { variantId: 'v1', sku: 'TWL', productName: 'Towel', quantity: '28' },
        { variantId: 'v2', sku: 'DHT', productName: 'Dhoti', quantity: '8' },
      ],
      meterRowsSkipped: 1,
    })
    expect(drafts[1]!.toWarehouseId).toBe('S2')
  })
  it('ignores rows without a shortfall and duplicates', () => {
    expect(buildReplenishmentDrafts([low({ quantity: 50 })])).toEqual([])
    expect(buildReplenishmentDrafts([low({}), low({})])[0]!.items).toHaveLength(1)
  })
  it('default source is the first active warehouse', () => {
    expect(
      defaultReplenishmentSource([
        { id: 'S', locationType: 'retail', isActive: true },
        { id: 'G0', locationType: 'warehouse', isActive: false },
        { id: 'G', locationType: 'warehouse', isActive: true },
      ]),
    ).toBe('G')
    expect(defaultReplenishmentSource([])).toBe('')
  })
})
