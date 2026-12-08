import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'

import { useApi } from '@/data/api-context'
import type { CatalogFilters } from '@/data/models'

/** All catalogue query keys start with ['catalog', ...] so one invalidation refreshes everything. */
export const catalogKeys = {
  all: ['catalog'] as const,
  items: (filters: CatalogFilters) => ['catalog', 'items', filters] as const,
  product: (id: string) => ['catalog', 'product', id] as const,
  priceHistory: (variantIds: string[]) => ['catalog', 'price-history', variantIds] as const,
  units: ['catalog', 'units'] as const,
  categories: ['catalog', 'categories'] as const,
  fabricCounts: ['catalog', 'fabric-counts'] as const,
  attributes: ['catalog', 'attributes'] as const,
  hsnCodes: ['catalog', 'hsn-codes'] as const,
  taxRates: ['catalog', 'tax-rates'] as const,
  bulkRules: ['catalog', 'bulk-rules'] as const,
}

export function useUnits() {
  const api = useApi()
  return useQuery({ queryKey: catalogKeys.units, queryFn: () => api.catalog.listUnits() })
}

export function useCategories() {
  const api = useApi()
  return useQuery({ queryKey: catalogKeys.categories, queryFn: () => api.catalog.listCategories() })
}

export function useFabricCounts() {
  const api = useApi()
  return useQuery({ queryKey: catalogKeys.fabricCounts, queryFn: () => api.catalog.listFabricCounts() })
}

export function useAttributes() {
  const api = useApi()
  return useQuery({ queryKey: catalogKeys.attributes, queryFn: () => api.catalog.listAttributes() })
}

export function useHsnCodes() {
  const api = useApi()
  return useQuery({ queryKey: catalogKeys.hsnCodes, queryFn: () => api.catalog.listHsnCodes() })
}

export function useTaxRates() {
  const api = useApi()
  return useQuery({ queryKey: catalogKeys.taxRates, queryFn: () => api.settings.listTaxRates() })
}

export function useBulkRules() {
  const api = useApi()
  return useQuery({ queryKey: catalogKeys.bulkRules, queryFn: () => api.catalog.listBulkRules() })
}

/** Refreshes every catalogue query and the dashboard after a mutation. */
export function useInvalidateCatalog() {
  const queryClient = useQueryClient()
  return useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: catalogKeys.all }),
      queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
    ])
  }, [queryClient])
}
