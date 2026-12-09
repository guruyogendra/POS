import { useQuery } from '@tanstack/react-query'

import { useApi } from '@/data/api-context'
import type { StockMovement } from '@/data/models'

/** Query keys for the inventory reports (all data is RLS-filtered per user). */
export const reportKeys = {
  all: ['reports'] as const,
  position: () => ['reports', 'inventory-position'] as const,
  inTransit: () => ['reports', 'in-transit'] as const,
  lowStock: () => ['reports', 'low-stock'] as const,
  transfers: (since: string) => ['reports', 'transfers', since] as const,
  movements: (types: readonly string[], since: string, warehouseId: string) => ['reports', 'movements', types.join(','), since, warehouseId] as const,
  locations: () => ['reports', 'locations'] as const,
}

export function useInventoryPosition() {
  const api = useApi()
  return useQuery({ queryKey: reportKeys.position(), queryFn: () => api.reports.inventoryPosition() })
}

export function useInTransit() {
  const api = useApi()
  return useQuery({ queryKey: reportKeys.inTransit(), queryFn: () => api.transfers.inTransit() })
}

export function useLowStock() {
  const api = useApi()
  return useQuery({ queryKey: reportKeys.lowStock(), queryFn: () => api.reorder.lowStock() })
}

export function useMyLocations() {
  const api = useApi()
  return useQuery({ queryKey: reportKeys.locations(), queryFn: () => api.locations.mine() })
}

export const MOVEMENT_LIMIT = 1000

export function useMovements(types: readonly StockMovement['type'][], since: string, warehouseId: string) {
  const api = useApi()
  return useQuery({
    queryKey: reportKeys.movements(types, since, warehouseId),
    queryFn: () =>
      api.inventory.movements({
        types: [...types],
        // India midnight of the chosen start date
        since: `${since}T00:00:00+05:30`,
        warehouseId: warehouseId || undefined,
        limit: MOVEMENT_LIMIT,
      }),
  })
}
