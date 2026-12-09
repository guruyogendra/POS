import { useQuery } from '@tanstack/react-query'

import { useApi } from '@/data/api-context'
import type { LocationAccess, Warehouse } from '@/data/models'
import type { AppRole } from '@/domain/permissions'
import { useAuth } from '@/features/auth/use-auth'

export const staffLocationKeys = {
  access: ['settings', 'location-access'] as const,
  locations: ['settings', 'locations'] as const,
}

export interface StaffLocationsData {
  locations: Warehouse[]
  access: LocationAccess[]
  isLoading: boolean
  error: unknown
}

/** All locations + every staff member's assignments (needs users.view; RLS enforces it). */
export function useStaffLocations(): StaffLocationsData {
  const api = useApi()
  const { can } = useAuth()
  const enabled = can('users.view')
  const locations = useQuery({ queryKey: staffLocationKeys.locations, queryFn: () => api.warehouses.list(), enabled })
  const access = useQuery({ queryKey: staffLocationKeys.access, queryFn: () => api.locations.access(), enabled })
  return {
    locations: locations.data ?? [],
    access: access.data ?? [],
    isLoading: locations.isLoading || access.isLoading,
    error: locations.error ?? access.error,
  }
}

/** How a role's location access works (mirrors app.can_access_location in the database). */
export type LocationScope = 'all' | 'all-read-only' | 'retail-auto' | 'assigned'

export function locationScope(role: AppRole): LocationScope {
  switch (role) {
    case 'owner':
      return 'all'
    case 'accountant':
      return 'all-read-only'
    case 'cashier':
      return 'retail-auto'
    case 'manager':
    case 'warehouse_staff':
      return 'assigned'
  }
}
