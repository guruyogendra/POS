import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'

import { useApi } from '@/data/api-context'
import type { InvoiceSummary, Payment } from '@/data/models'
import { todayInIndia } from '@/domain/dates'

import { buildReceivableRows, isOpenInvoice, type ReceivableRow } from './credit-calc'

export const keys = {
  settings: ['credit', 'settings'] as const,
  customers: (search: string, includeInactive: boolean) => ['customers', 'list', search, includeInactive] as const,
  balances: ['customers', 'balances'] as const,
  customer: (id: string) => ['customers', 'detail', id] as const,
  customerInvoices: (id: string) => ['customers', 'invoices', id] as const,
  ledger: (id: string) => ['credit', 'ledger', id] as const,
  openCredit: ['credit', 'open-invoices'] as const,
  allocations: (ids: string[]) => ['credit', 'allocations', ids] as const,
  invoiceRates: (ids: string[]) => ['credit', 'invoice-rates', ids] as const,
  payments: (filters: { status?: Payment['status']; customerId?: string }) => ['payments', 'list', filters] as const,
}

/** Refreshes every view that depends on payments, ledgers or customers. */
export function invalidateCreditData(qc: QueryClient) {
  return Promise.all(
    [['customers'], ['credit'], ['payments'], ['invoices'], ['dashboard']].map((queryKey) => qc.invalidateQueries({ queryKey })),
  )
}

export function useInvalidateCreditData() {
  const qc = useQueryClient()
  return () => invalidateCreditData(qc)
}

export function useBusinessSettings() {
  const api = useApi()
  return useQuery({ queryKey: keys.settings, queryFn: () => api.settings.get(), staleTime: 60_000 })
}

/**
 * Open invoices → receivable rows with aging and a client-side interest
 * estimate (allocations + each invoice's stored interest rate).
 */
export function useReceivables(invoices: InvoiceSummary[] | undefined, enabled = true) {
  const api = useApi()
  const settings = useBusinessSettings()
  const open = useMemo(() => (invoices ?? []).filter(isOpenInvoice), [invoices])
  const ids = useMemo(() => open.map((i) => i.id).sort(), [open])
  const creditIds = useMemo(() => open.filter((i) => i.isCreditSale).map((i) => i.id).sort(), [open])

  const allocations = useQuery({
    queryKey: keys.allocations(ids),
    queryFn: () => api.credit.allocations(ids),
    enabled: enabled && ids.length > 0,
  })
  const rates = useQuery({
    queryKey: keys.invoiceRates(creditIds),
    queryFn: async () => {
      const details = await Promise.all(creditIds.map((id) => api.sales.getInvoice(id)))
      return Object.fromEntries(details.map((d) => [d.id, d.interestRatePercent])) as Record<string, number | null>
    },
    enabled: enabled && creditIds.length > 0,
    staleTime: 5 * 60_000,
  })

  const today = todayInIndia()
  const rows: ReceivableRow[] | undefined = useMemo(() => {
    if (!settings.data) return undefined
    if (ids.length > 0 && !allocations.data) return undefined
    if (creditIds.length > 0 && !rates.data) return undefined
    return buildReceivableRows({
      invoices: open,
      allocations: allocations.data ?? [],
      invoiceRates: rates.data ?? {},
      settings: settings.data,
      asOf: today,
    })
  }, [settings.data, allocations.data, rates.data, open, ids.length, creditIds.length, today])

  return {
    rows,
    settings: settings.data,
    asOf: today,
    isLoading: settings.isLoading || allocations.isLoading || rates.isLoading,
    error: settings.error ?? allocations.error ?? rates.error,
    refetch: () => {
      void settings.refetch()
      void allocations.refetch()
      void rates.refetch()
    },
  }
}
