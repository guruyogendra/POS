import { toCsvText } from '@/lib/csv'
/**
 * Pure aggregation helpers for the inventory reports.
 *
 * Rules:
 *  - Meters and pieces are NEVER added together: every total carries both,
 *    separately.
 *  - Quantities are summed as integer thousandths (milli) to avoid float drift.
 *  - Valuation only uses a recorded current purchase cost. Items without a
 *    cost are counted and listed as "cost not set" — never estimated.
 */
import { mulDivRound, toScaledInt } from '@/domain/decimal'
import { fromMilli, toMilli, type UomKind } from '@/domain/quantity'
import type { InTransitRow, InventoryPositionRow, LocationType, StockMovement, StockTransfer } from '@/data/models'

export interface QtySplit {
  meters: number
  pieces: number
}

/** Accumulator in milli units so sums stay exact. */
interface MilliSplit {
  meters: number
  pieces: number
}

const emptyMilli = (): MilliSplit => ({ meters: 0, pieces: 0 })
const addMilli = (acc: MilliSplit, uom: UomKind, quantity: number): void => {
  if (uom === 'meter') acc.meters += toMilli(quantity)
  else acc.pieces += toMilli(quantity)
}
const toSplit = (m: MilliSplit): QtySplit => ({ meters: fromMilli(m.meters), pieces: fromMilli(m.pieces) })

export const isEmptySplit = (s: QtySplit): boolean => s.meters === 0 && s.pieces === 0

// ---------------------------------------------------------------------------
// Stock summary
// ---------------------------------------------------------------------------

export interface StockSummary {
  total: QtySplit
  warehouse: QtySplit
  retail: QtySplit
  inTransit: QtySplit
  /** Distinct transfers with dispatched-but-not-received stock. */
  inTransitTransfers: number
  locations: { warehouseId: string; name: string; type: LocationType; stock: QtySplit }[]
}

/**
 * In-transit transfer items: meter goods always move as whole rolls (roll id
 * set); piece goods never have a roll. The variant's unit from the position
 * rows is preferred when known.
 */
export function inTransitUom(row: Pick<InTransitRow, 'rollId' | 'variantId'>, uomByVariant?: Map<string, UomKind>): UomKind {
  return uomByVariant?.get(row.variantId) ?? (row.rollId ? 'meter' : 'piece')
}

export function stockSummary(position: InventoryPositionRow[], inTransit: InTransitRow[] = []): StockSummary {
  const total = emptyMilli()
  const warehouse = emptyMilli()
  const retail = emptyMilli()
  const transit = emptyMilli()
  const perLocation = new Map<string, { name: string; type: LocationType; acc: MilliSplit }>()
  const uomByVariant = new Map<string, UomKind>()
  for (const r of position) {
    uomByVariant.set(r.variantId, r.uom)
    addMilli(total, r.uom, r.quantity)
    addMilli(r.locationType === 'retail' ? retail : warehouse, r.uom, r.quantity)
    let loc = perLocation.get(r.warehouseId)
    if (!loc) {
      loc = { name: r.locationName, type: r.locationType, acc: emptyMilli() }
      perLocation.set(r.warehouseId, loc)
    }
    addMilli(loc.acc, r.uom, r.quantity)
  }
  for (const t of inTransit) addMilli(transit, inTransitUom(t, uomByVariant), t.quantity)
  return {
    total: toSplit(total),
    warehouse: toSplit(warehouse),
    retail: toSplit(retail),
    inTransit: toSplit(transit),
    inTransitTransfers: new Set(inTransit.map((t) => t.transferId)).size,
    locations: [...perLocation.entries()]
      .map(([warehouseId, l]) => ({ warehouseId, name: l.name, type: l.type, stock: toSplit(l.acc) }))
      .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'warehouse' ? -1 : 1)),
  }
}

// ---------------------------------------------------------------------------
// Grouped stock (by product / brand / category / size)
// ---------------------------------------------------------------------------

export type StockDimension = 'product' | 'brand' | 'category' | 'size'

export interface StockGroupRow {
  key: string
  label: string
  /** Extra context, e.g. category for a product. */
  detail: string | null
  retail: QtySplit
  warehouse: QtySplit
  total: QtySplit
}

const NO_BRAND = 'No brand'
const NO_SIZE = 'No size'

function dimensionKey(r: InventoryPositionRow, dim: StockDimension): { key: string; label: string; detail: string | null } {
  switch (dim) {
    case 'product':
      return { key: r.productId, label: r.productName, detail: [r.brandName, r.categoryName].filter(Boolean).join(' · ') || null }
    case 'brand':
      return { key: r.brandId ?? '__none__', label: r.brandName ?? NO_BRAND, detail: null }
    case 'category':
      return { key: r.categoryId, label: r.categoryName, detail: null }
    case 'size': {
      const size = r.size?.trim()
      return { key: size ? size.toLowerCase() : '__none__', label: size || NO_SIZE, detail: null }
    }
  }
}

export function groupStock(position: InventoryPositionRow[], dim: StockDimension): StockGroupRow[] {
  const groups = new Map<string, { label: string; detail: string | null; retail: MilliSplit; warehouse: MilliSplit; total: MilliSplit }>()
  for (const r of position) {
    const k = dimensionKey(r, dim)
    let g = groups.get(k.key)
    if (!g) {
      g = { label: k.label, detail: k.detail, retail: emptyMilli(), warehouse: emptyMilli(), total: emptyMilli() }
      groups.set(k.key, g)
    }
    addMilli(r.locationType === 'retail' ? g.retail : g.warehouse, r.uom, r.quantity)
    addMilli(g.total, r.uom, r.quantity)
  }
  return [...groups.entries()]
    .map(([key, g]) => ({ key, label: g.label, detail: g.detail, retail: toSplit(g.retail), warehouse: toSplit(g.warehouse), total: toSplit(g.total) }))
    .sort((a, b) => {
      // "No brand" / "No size" last
      const an = a.key === '__none__' ? 1 : 0
      const bn = b.key === '__none__' ? 1 : 0
      return an - bn || a.label.localeCompare(b.label, undefined, { numeric: true })
    })
}

// ---------------------------------------------------------------------------
// Monthly transfers
// ---------------------------------------------------------------------------

export const OPEN_TRANSFER_STATUSES: readonly StockTransfer['status'][] = ['requested', 'approved', 'dispatched']

export interface TransferMonthRow {
  /** 'YYYY-MM' */
  month: string
  receivedCount: number
  /** Received warehouse → retail (the replenishment flow). */
  receivedToRetail: QtySplit
  /** Received in any other direction (retail → warehouse, between warehouses/shops). */
  receivedOther: QtySplit
  openCount: number
  openQuantity: QtySplit
}

/** Groups transfers by month of transfer date. Rejected/cancelled transfers are ignored. */
export function groupTransfersByMonth(transfers: StockTransfer[]): TransferMonthRow[] {
  const months = new Map<string, { receivedCount: number; toRetail: MilliSplit; other: MilliSplit; openCount: number; open: MilliSplit }>()
  for (const t of transfers) {
    const isOpen = OPEN_TRANSFER_STATUSES.includes(t.status)
    if (t.status !== 'received' && !isOpen) continue
    const month = t.transferDate.slice(0, 7)
    let m = months.get(month)
    if (!m) {
      m = { receivedCount: 0, toRetail: emptyMilli(), other: emptyMilli(), openCount: 0, open: emptyMilli() }
      months.set(month, m)
    }
    const target = isOpen ? m.open : t.fromType === 'warehouse' && t.toType === 'retail' ? m.toRetail : m.other
    if (isOpen) m.openCount += 1
    else m.receivedCount += 1
    target.meters += toMilli(t.totalMeters)
    target.pieces += toMilli(t.totalPieces)
  }
  return [...months.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([month, m]) => ({
      month,
      receivedCount: m.receivedCount,
      receivedToRetail: toSplit(m.toRetail),
      receivedOther: toSplit(m.other),
      openCount: m.openCount,
      openQuantity: toSplit(m.open),
    }))
}

/** 'YYYY-MM' → 'Dec 2026'. */
export function formatMonth(month: string): string {
  const [y, m] = month.split('-').map(Number)
  if (!y || !m) return month
  return new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 1)))
}

/**
 * True when a warehouse → retail transfer was requested in the given month
 * (any status except rejected/cancelled — a request that was later refused
 * does not count as replenishment done).
 */
export function hasReplenishmentRequestInMonth(transfers: StockTransfer[], month: string): boolean {
  return transfers.some(
    (t) =>
      t.fromType === 'warehouse' &&
      t.toType === 'retail' &&
      t.status !== 'rejected' &&
      t.status !== 'cancelled' &&
      (t.requestedAt ?? t.transferDate).slice(0, 7) === month,
  )
}

/** Monthly replenishment reminder: day set, today on/after it, and nothing requested yet this month. */
export function isReplenishmentDue(dayOfMonth: number | null | undefined, today: string, transfers: StockTransfer[]): boolean {
  if (!dayOfMonth) return false
  const day = Number(today.slice(8, 10))
  if (day < dayOfMonth) return false
  return !hasReplenishmentRequestInMonth(transfers, today.slice(0, 7))
}

// ---------------------------------------------------------------------------
// Adjustments / damage
// ---------------------------------------------------------------------------

export const ADJUSTMENT_TYPES = ['adjustment_increase', 'adjustment_decrease'] as const satisfies readonly StockMovement['type'][]
export const DAMAGE_TYPES = ['damage'] as const satisfies readonly StockMovement['type'][]

/** Sum of signed deltas split by unit (e.g. net adjustment, total damaged). */
export function sumMovements(movements: Pick<StockMovement, 'uom' | 'delta'>[]): QtySplit {
  const acc = emptyMilli()
  for (const m of movements) addMilli(acc, m.uom, m.delta)
  return toSplit(acc)
}

// ---------------------------------------------------------------------------
// Valuation
// ---------------------------------------------------------------------------

export type ValuationDimension = 'location' | 'category' | 'brand'

export interface ValuationGroup {
  key: string
  label: string
  /** Sum of quantity × current cost over items WITH a cost (rupees, 2 dp). */
  value: number
  costedQuantity: QtySplit
  /** Stock lines without a recorded cost (excluded from value). */
  uncostedLines: number
  uncostedQuantity: QtySplit
}

export interface ValuationResult {
  totalValue: number
  costedLines: number
  uncostedLines: number
  uncostedQuantity: QtySplit
  groups: ValuationGroup[]
  /** Stock lines (quantity ≠ 0) without a cost, for listing. */
  uncosted: InventoryPositionRow[]
}

function lineValuePaise(r: InventoryPositionRow): number | null {
  if (r.unitCost === null) return null
  // Prefer the database-computed (rounded) value; otherwise compute exactly from the recorded cost.
  if (r.stockValue !== null) return toScaledInt(r.stockValue, 2)
  return mulDivRound(toMilli(r.quantity), toScaledInt(r.unitCost, 2), 1000)
}

function valuationKey(r: InventoryPositionRow, dim: ValuationDimension): { key: string; label: string } {
  if (dim === 'location') return { key: r.warehouseId, label: `${r.locationName} (${r.locationType === 'retail' ? 'Retail' : 'Warehouse'})` }
  if (dim === 'category') return { key: r.categoryId, label: r.categoryName }
  return { key: r.brandId ?? '__none__', label: r.brandName ?? NO_BRAND }
}

export function valuation(position: InventoryPositionRow[], dim: ValuationDimension): ValuationResult {
  const groups = new Map<string, { label: string; value: number; costed: MilliSplit; uncostedLines: number; uncosted: MilliSplit }>()
  const uncosted: InventoryPositionRow[] = []
  const uncostedQty = emptyMilli()
  let total = 0
  let costedLines = 0
  for (const r of position) {
    if (r.quantity === 0) continue
    const k = valuationKey(r, dim)
    let g = groups.get(k.key)
    if (!g) {
      g = { label: k.label, value: 0, costed: emptyMilli(), uncostedLines: 0, uncosted: emptyMilli() }
      groups.set(k.key, g)
    }
    const v = lineValuePaise(r)
    if (v === null) {
      g.uncostedLines += 1
      addMilli(g.uncosted, r.uom, r.quantity)
      addMilli(uncostedQty, r.uom, r.quantity)
      uncosted.push(r)
    } else {
      g.value += v
      total += v
      costedLines += 1
      addMilli(g.costed, r.uom, r.quantity)
    }
  }
  return {
    totalValue: total / 100,
    costedLines,
    uncostedLines: uncosted.length,
    uncostedQuantity: toSplit(uncostedQty),
    uncosted,
    groups: [...groups.entries()]
      .map(([key, g]) => ({
        key,
        label: g.label,
        value: g.value / 100,
        costedQuantity: toSplit(g.costed),
        uncostedLines: g.uncostedLines,
        uncostedQuantity: toSplit(g.uncosted),
      }))
      .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label)),
  }
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

export type CsvCell = string | number | null | undefined

export function toCsv(headers: string[], rows: CsvCell[][]): string {
  // Shared helper: quoting + spreadsheet formula-injection guard.
  return toCsvText([headers, ...rows], false)
}
