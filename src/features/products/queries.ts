import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'

import { useApi } from '@/data/api-context'
import type { CatalogFilters } from '@/data/models'

/** All catalogue query keys start with ['catalog', ...] so one invalidation refreshes everything. */
export const catalogKeys = {
  all: ['catalog'] as const,
  items: (filters: CatalogFilters) => ['catalog', 'items', filters] as const,
  /** Cost is part of the key: the same product loaded with and without purchase costs must not share a cache entry. */
  product: (id: string, includeCost = false) => ['catalog', 'product', id, { includeCost }] as const,
  priceHistory: (variantIds: string[]) => ['catalog', 'price-history', variantIds] as const,
  units: ['catalog', 'units'] as const,
  categories: ['catalog', 'categories'] as const,
  fabricCounts: ['catalog', 'fabric-counts'] as const,
  attributes: ['catalog', 'attributes'] as const,
  hsnCodes: ['catalog', 'hsn-codes'] as const,
  taxRates: ['catalog', 'tax-rates'] as const,
  bulkRules: ['catalog', 'bulk-rules'] as const,
  brands: ['catalog', 'brands'] as const,
  attributeScopes: ['catalog', 'attribute-scopes'] as const,
  myLocations: ['catalog', 'my-locations'] as const,
  lowStock: ['catalog', 'low-stock'] as const,
  inventoryPosition: ['catalog', 'inventory-position'] as const,
  customerPrices: (variantId: string) => ['catalog', 'customer-prices', variantId] as const,
  priceSuggestions: ['catalog', 'price-suggestions'] as const,
  productTaxHistory: (productId: string) => ['catalog', 'product-tax-history', productId] as const,
}

/** Shared with the rest of the app (same key and query function as Settings / POS). */
export const SETTINGS_KEY = ['settings'] as const

/** Business settings, used here for the per-channel GST basis of prices. Readable by every member. */
export function useBusinessSettings() {
  const api = useApi()
  return useQuery({ queryKey: SETTINGS_KEY, queryFn: () => api.settings.get(), staleTime: 60_000 })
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

export function useBrands() {
  const api = useApi()
  return useQuery({ queryKey: catalogKeys.brands, queryFn: () => api.brands.list() })
}

export function useAttributeScopes() {
  const api = useApi()
  return useQuery({ queryKey: catalogKeys.attributeScopes, queryFn: () => api.attributeScopes.list() })
}

/** Locations the user may access (database-enforced); used to decide which stock columns are meaningful. */
export function useMyLocations() {
  const api = useApi()
  return useQuery({ queryKey: catalogKeys.myLocations, queryFn: () => api.locations.mine() })
}

/** Variant ids at or below a reorder level (inventory.view only; empty otherwise). */
export function useLowStock(enabled: boolean) {
  const api = useApi()
  return useQuery({ queryKey: catalogKeys.lowStock, queryFn: () => api.reorder.lowStock(), enabled, retry: false })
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
