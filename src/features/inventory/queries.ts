import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'

import { useApi } from '@/data/api-context'
import type { LocationType, RollFilters, StockMovement, TransferStatus } from '@/data/models'
import { todayInIndia } from '@/domain/dates'
import { toMilli, type Milli } from '@/domain/quantity'

export const inventoryKeys = {
  all: ['inventory'] as const,
  rolls: (filters: RollFilters) => ['inventory', 'rolls', filters] as const,
  stockLevels: (warehouseId?: string) => ['inventory', 'stock-levels', warehouseId ?? 'all'] as const,
  movements: (filters: { rollId?: string; variantId?: string; warehouseId?: string; types?: StockMovement['type'][]; since?: string; limit?: number }) =>
    ['inventory', 'movements', filters] as const,
  myLocations: ['inventory', 'my-locations'] as const,
  transfers: (filters: { status?: TransferStatus[]; since?: string }) => ['inventory', 'transfers', 'list', filters] as const,
  transfer: (id: string) => ['inventory', 'transfers', 'detail', id] as const,
  lowStock: ['inventory', 'low-stock'] as const,
  reorderLevels: ['inventory', 'reorder-levels'] as const,
  variantPicker: (uom: string, search: string) => ['inventory', 'variant-picker', uom, search] as const,
  remnantThreshold: ['inventory', 'remnant-threshold'] as const,
}
export const warehouseKeys = { all: ['warehouses'] as const }
export const supplierKeys = { all: ['suppliers'] as const, list: (search: string) => ['suppliers', search] as const }

export function useWarehouses() {
  const api = useApi()
  return useQuery({ queryKey: warehouseKeys.all, queryFn: () => api.warehouses.list() })
}

export function useActiveWarehouses() {
  const q = useWarehouses()
  return { ...q, data: q.data?.filter((w) => w.isActive) }
}

/** Locations the signed-in user may access (database-enforced) — use for every location picker. */
export function useMyLocations() {
  const api = useApi()
  return useQuery({ queryKey: inventoryKeys.myLocations, queryFn: () => api.locations.mine(), staleTime: 60_000 })
}

/** Active accessible locations, optionally only one channel type (retail shops or warehouses). */
export function useActiveMyLocations(locationType?: LocationType) {
  const q = useMyLocations()
  return { ...q, data: q.data?.filter((w) => w.isActive && (!locationType || w.locationType === locationType)) }
}

/** Remnant threshold in milli-meters (null = remnant classification disabled). Used for previews only. */
export function useRemnantThresholdMilli(): Milli | null {
  const api = useApi()
  const q = useQuery({
    queryKey: inventoryKeys.remnantThreshold,
    queryFn: async () => (await api.settings.get()).remnantThresholdMeters,
    staleTime: 5 * 60_000,
  })
  const v = q.data
  return v === null || v === undefined ? null : toMilli(v)
}

/** Invalidates everything that depends on stock after a stock mutation. */
export function useInvalidateStock() {
  const qc = useQueryClient()
  return useCallback(async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['inventory'] }),
      qc.invalidateQueries({ queryKey: ['catalog'] }),
      qc.invalidateQueries({ queryKey: ['dashboard'] }),
    ])
  }, [qc])
}

/** Timestamp → India calendar date (YYYY-MM-DD) for date-only display. */
export function indiaDate(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : todayInIndia(d)
}

/** Meters with up to 3 decimals; returns an error message or null. */
export function meterError(value: string, { allowZero = false } = {}): string | null {
  const t = value.trim()
  if (!t) return 'Required'
  if (!/^\d+(\.\d{1,3})?$/.test(t)) return 'Enter meters with up to 3 decimals'
  const milli = toMilli(t)
  if (!allowZero && milli <= 0) return 'Must be greater than zero'
  return null
}

/** Whole pieces; returns an error message or null. */
export function piecesError(value: string, { allowZero = false } = {}): string | null {
  const t = value.trim()
  if (!t) return 'Required'
  if (!/^\d+$/.test(t)) return 'Enter a whole number'
  if (!allowZero && Number(t) <= 0) return 'Must be greater than zero'
  return null
}
