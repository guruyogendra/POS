import type { LocationType, LowStockRow, StockTransfer, TransferStatus } from '@/data/models'

export const TRANSFER_STATUSES: TransferStatus[] = ['requested', 'approved', 'dispatched', 'received', 'rejected', 'cancelled']

export const TRANSFER_STATUS_LABELS: Record<TransferStatus, string> = {
  requested: 'Requested',
  approved: 'Approved',
  dispatched: 'In transit',
  received: 'Received',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
}

export interface TransferActionContext {
  /** transfers.approve */
  canApprove: boolean
  /** inventory.transfer */
  canTransfer: boolean
  /** Location ids the user may access (api.locations.mine()); undefined = unknown, do not narrow. */
  accessibleIds?: ReadonlySet<string>
}

export interface TransferActions {
  approve: boolean
  reject: boolean
  dispatch: boolean
  receive: boolean
  cancel: boolean
}

/**
 * Which workflow buttons to show for a transfer. Mirrors the checks in the
 * SQL functions (approve/reject/cancel/dispatch/receive_stock_transfer); the
 * database remains the authority, this only avoids offering doomed actions.
 * Cancel is offered to anyone with inventory.transfer because the server also
 * allows the original requester (whose id the list view does not expose).
 */
export function transferActions(
  t: Pick<StockTransfer, 'status' | 'fromWarehouseId' | 'toWarehouseId'>,
  ctx: TransferActionContext,
): TransferActions {
  const has = (id: string) => !ctx.accessibleIds || ctx.accessibleIds.has(id)
  const open = t.status === 'requested' || t.status === 'approved'
  return {
    approve: ctx.canApprove && t.status === 'requested' && has(t.fromWarehouseId) && has(t.toWarehouseId),
    reject: ctx.canApprove && open,
    dispatch: ctx.canTransfer && t.status === 'approved' && has(t.fromWarehouseId),
    receive: ctx.canTransfer && t.status === 'dispatched' && has(t.toWarehouseId),
    cancel: ctx.canTransfer && open,
  }
}

export function hasAnyAction(a: TransferActions): boolean {
  return a.approve || a.reject || a.dispatch || a.receive || a.cancel
}

/** The normal replenishment direction is wholesale warehouse → retail shop. */
export function isUsualDirection(fromType: LocationType | null | undefined, toType: LocationType | null | undefined): boolean {
  return fromType === 'warehouse' && toType === 'retail'
}

/** 'YYYY-MM' → first day of that month and first day of the next ('YYYY-MM-DD'), or null when invalid/empty. */
export function monthRange(month: string): { since: string; until: string } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(month.trim())
  if (!m) return null
  const y = Number(m[1])
  const mo = Number(m[2])
  if (mo < 1 || mo > 12) return null
  const ny = mo === 12 ? y + 1 : y
  const nm = mo === 12 ? 1 : mo + 1
  return { since: `${m[1]}-${m[2]}-01`, until: `${ny}-${String(nm).padStart(2, '0')}-01` }
}

/** Transfers whose transfer date falls inside the month (empty month = all). */
export function filterByMonth<T extends Pick<StockTransfer, 'transferDate'>>(rows: readonly T[], month: string): T[] {
  const r = monthRange(month)
  if (!r) return [...rows]
  return rows.filter((t) => t.transferDate >= r.since && t.transferDate < r.until)
}

export interface TimelineStep {
  key: 'requested' | 'approved' | 'dispatched' | 'received' | 'rejected' | 'cancelled'
  label: string
  by: string | null
  at: string | null
  done: boolean
  note?: string | null
}

/** Ordered workflow history for the detail view. Closed (rejected/cancelled) transfers end with the closing step. */
export function transferTimeline(t: StockTransfer): TimelineStep[] {
  const steps: TimelineStep[] = [
    { key: 'requested', label: 'Requested', by: t.requestedByName, at: t.requestedAt ?? t.createdAt, done: true },
    { key: 'approved', label: 'Approved', by: t.approvedByName, at: t.approvedAt, done: !!t.approvedAt },
    { key: 'dispatched', label: 'Dispatched', by: t.dispatchedByName, at: t.dispatchedAt, done: !!t.dispatchedAt },
    { key: 'received', label: 'Received', by: t.receivedByName, at: t.receivedAt, done: !!t.receivedAt },
  ]
  if (t.status === 'rejected' || t.status === 'cancelled') {
    return [
      ...steps.filter((s) => s.done),
      {
        key: t.status,
        label: t.status === 'rejected' ? 'Rejected' : 'Cancelled',
        by: null,
        at: t.closedAt,
        done: true,
        note: t.closeReason,
      },
    ]
  }
  return steps
}

/** Draft piece line of a transfer request form (quantity kept as typed text). */
export interface DraftPieceItem {
  variantId: string
  sku: string
  productName: string
  quantity: string
}

export interface ReplenishmentDraft {
  toWarehouseId: string
  toName: string
  items: DraftPieceItem[]
  /** Meter-based rows at this location: rolls must be chosen by hand. */
  meterRowsSkipped: number
}

/**
 * Turns low-stock rows into one replenishment request draft per retail
 * location: piece items only, quantity = shortfall rounded up to whole pieces.
 * Meter items move as whole rolls, so they are counted but not pre-filled.
 */
export function buildReplenishmentDrafts(rows: readonly LowStockRow[]): ReplenishmentDraft[] {
  const byLocation = new Map<string, ReplenishmentDraft>()
  for (const r of rows) {
    if (r.locationType !== 'retail') continue
    const shortfall = shortfallOf(r)
    if (shortfall <= 0) continue
    let d = byLocation.get(r.warehouseId)
    if (!d) {
      d = { toWarehouseId: r.warehouseId, toName: r.locationName, items: [], meterRowsSkipped: 0 }
      byLocation.set(r.warehouseId, d)
    }
    if (r.uom !== 'piece') {
      d.meterRowsSkipped++
      continue
    }
    if (d.items.some((i) => i.variantId === r.variantId)) continue
    d.items.push({ variantId: r.variantId, sku: r.sku, productName: r.productName, quantity: String(Math.ceil(shortfall)) })
  }
  return [...byLocation.values()]
}

/** Minimum minus current stock (never negative), rounded to 3 decimals. */
export function shortfallOf(r: Pick<LowStockRow, 'minQuantity' | 'quantity'>): number {
  return Math.max(0, Math.round((r.minQuantity - r.quantity) * 1000) / 1000)
}

/** Picks the default source for a replenishment: the first active wholesale warehouse the user can access. */
export function defaultReplenishmentSource(locations: readonly { id: string; locationType: LocationType; isActive: boolean }[]): string {
  return locations.find((l) => l.isActive && l.locationType === 'warehouse')?.id ?? ''
}
