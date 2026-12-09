import { describe, expect, it } from 'vitest'

import {
  availableChannelTypes,
  channelWarehouseId,
  encodeChannel,
  filterByChannel,
  locationLabel,
  parseChannel,
  transferMatchesChannel,
} from './channels'

const rows = [
  { id: 1, warehouseId: 'S', locationType: 'retail' as const },
  { id: 2, warehouseId: 'G', locationType: 'warehouse' as const },
  { id: 3, warehouseId: 'S2', locationType: 'retail' as const },
]

describe('channel filter', () => {
  it('round-trips through the URL encoding', () => {
    for (const v of ['', 'type:retail', 'type:warehouse', 'loc:abc']) expect(encodeChannel(parseChannel(v))).toBe(v)
    expect(parseChannel('garbage')).toEqual({ kind: 'all' })
    expect(parseChannel('loc:')).toEqual({ kind: 'all' })
    expect(parseChannel(null)).toEqual({ kind: 'all' })
  })
  it('filters rows by type or location', () => {
    expect(filterByChannel(rows, parseChannel('')).map((r) => r.id)).toEqual([1, 2, 3])
    expect(filterByChannel(rows, parseChannel('type:retail')).map((r) => r.id)).toEqual([1, 3])
    expect(filterByChannel(rows, parseChannel('type:warehouse')).map((r) => r.id)).toEqual([2])
    expect(filterByChannel(rows, parseChannel('loc:S2')).map((r) => r.id)).toEqual([3])
  })
  it('passes a single location to the server only for location filters', () => {
    expect(channelWarehouseId(parseChannel('loc:G'))).toBe('G')
    expect(channelWarehouseId(parseChannel('type:retail'))).toBeUndefined()
  })
  it('matches transfers on either end', () => {
    const tr = { fromWarehouseId: 'G', fromType: 'warehouse' as const, toWarehouseId: 'S', toType: 'retail' as const }
    expect(transferMatchesChannel(parseChannel('type:retail'), tr)).toBe(true)
    expect(transferMatchesChannel(parseChannel('loc:G'), tr)).toBe(true)
    expect(transferMatchesChannel(parseChannel('loc:S2'), tr)).toBe(false)
    // Unknown (inaccessible) end has a null type and never matches a type filter by itself.
    expect(transferMatchesChannel(parseChannel('type:warehouse'), { ...tr, fromType: null })).toBe(false)
  })
  it('offers only channel types the user has', () => {
    expect(availableChannelTypes([{ locationType: 'retail' }])).toEqual(['retail'])
    expect(availableChannelTypes([{ locationType: 'warehouse' }, { locationType: 'retail' }])).toEqual(['retail', 'warehouse'])
  })
  it('labels locations with their type', () => {
    expect(locationLabel({ code: 'MAIN', name: 'Shop', locationType: 'retail' })).toBe('MAIN — Shop (Retail shop)')
  })
})
