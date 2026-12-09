import type { LocationType, Warehouse } from '@/data/models'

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
