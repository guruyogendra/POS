import type { LocationType, Warehouse } from '@/data/models'
import { fromMilli, toMilli } from '@/domain/quantity'

/**
 * Stock channel / location filter for the inventory views.
 * Access itself is enforced by PostgreSQL (RLS); this only narrows what the
 * user already may see. Encoded as a string so it can live in the URL.
 *  ''              → all accessible locations
 *  'type:retail'   → every retail shop
 *  'type:warehouse'→ every wholesale warehouse
 *  'loc:<uuid>'    → one location
 */
export type ChannelFilter = { kind: 'all' } | { kind: 'type'; type: LocationType } | { kind: 'location'; id: string }

export { LOCATION_TYPE_LABELS } from '@/components/common/location-type'
import { LOCATION_TYPE_LABELS } from '@/components/common/location-type'

export function parseChannel(value: string | null | undefined): ChannelFilter {
  const v = value ?? ''
  if (v === 'type:retail') return { kind: 'type', type: 'retail' }
  if (v === 'type:warehouse') return { kind: 'type', type: 'warehouse' }
  if (v.startsWith('loc:') && v.length > 4) return { kind: 'location', id: v.slice(4) }
  return { kind: 'all' }
}

export function encodeChannel(f: ChannelFilter): string {
  if (f.kind === 'type') return `type:${f.type}`
  if (f.kind === 'location') return `loc:${f.id}`
  return ''
}

/** Single location id to pass to the API (server-side filter), if the filter names one. */
export function channelWarehouseId(f: ChannelFilter): string | undefined {
  return f.kind === 'location' ? f.id : undefined
}

export function matchesChannel(f: ChannelFilter, row: { warehouseId: string; locationType: LocationType | null }): boolean {
  if (f.kind === 'all') return true
  if (f.kind === 'location') return row.warehouseId === f.id
  return row.locationType === f.type
}

export function filterByChannel<T extends { warehouseId: string; locationType: LocationType | null }>(rows: readonly T[], f: ChannelFilter): T[] {
  return f.kind === 'all' ? [...rows] : rows.filter((r) => matchesChannel(f, r))
}

/** A transfer matches when either end matches the filter. */
export function transferMatchesChannel(
  f: ChannelFilter,
  t: { fromWarehouseId: string; fromType: LocationType | null; toWarehouseId: string; toType: LocationType | null },
): boolean {
  return (
    matchesChannel(f, { warehouseId: t.fromWarehouseId, locationType: t.fromType }) ||
    matchesChannel(f, { warehouseId: t.toWarehouseId, locationType: t.toType })
  )
}

/** Channel-type options worth offering: only types the user actually has locations of. */
export function availableChannelTypes(locations: readonly Pick<Warehouse, 'locationType'>[]): LocationType[] {
  const types: LocationType[] = []
  for (const t of ['retail', 'warehouse'] as const) if (locations.some((l) => l.locationType === t)) types.push(t)
  return types
}

export function locationLabel(w: Pick<Warehouse, 'code' | 'name' | 'locationType'>): string {
  return `${w.code} — ${w.name} (${LOCATION_TYPE_LABELS[w.locationType]})`
}

/**
 * Locks a filter to one channel type (retail / warehouse inventory pages): a
 * single location is kept only if it is one of the caller's locations of that
 * type; anything else becomes "every location of that type". UI narrowing only.
 */
export function lockChannel(f: ChannelFilter, type: LocationType, locations: readonly Pick<Warehouse, 'id' | 'locationType'>[]): ChannelFilter {
  if (f.kind === 'location' && locations.some((l) => l.id === f.id && l.locationType === type)) return f
  return { kind: 'type', type }
}

/** Meters and pieces summed separately (never added together), exact via milli units. */
export function sumStock(rows: readonly { uom: 'meter' | 'piece'; quantity: number; rollCount?: number | null }[]): { meters: number; pieces: number; rolls: number } {
  let meters = 0
  let pieces = 0
  let rolls = 0
  for (const r of rows) {
    if (r.uom === 'meter') {
      meters += toMilli(r.quantity)
      rolls += r.rollCount ?? 0
    } else pieces += toMilli(r.quantity)
  }
  return { meters: fromMilli(meters), pieces: fromMilli(pieces), rolls }
}
