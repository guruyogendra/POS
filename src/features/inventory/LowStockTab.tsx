import { useQuery } from '@tanstack/react-query'
import { BellRing, Plus, Truck } from 'lucide-react'
import { useState } from 'react'

import { EmptyState, QueryState } from '@/components/common/QueryState'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useApi } from '@/data/api-context'
import { useAuth } from '@/features/auth/use-auth'
import { formatStock } from '@/lib/format'

import { filterByChannel, type ChannelFilter } from './channels'
import { inventoryKeys, useMyLocations } from './queries'
import { ReorderLevelDialog, type ReorderTarget } from './ReorderLevelDialog'
import type { TransferRequestPrefill } from './TransferRequestDialog'
import { buildReplenishmentDrafts, defaultReplenishmentSource, shortfallOf } from './transfers'
import { LocationTypeBadge } from './ui'

export function LowStockTab({ channel, onRequestTransfer }: { channel: ChannelFilter; onRequestTransfer: (prefill: TransferRequestPrefill) => void }) {
  const api = useApi()
  const { can } = useAuth()
  const canSet = can('inventory.adjust') || can('warehouses.manage')
  const canRequest = can('inventory.transfer')
  const locations = useMyLocations()
  const q = useQuery({ queryKey: inventoryKeys.lowStock, queryFn: () => api.reorder.lowStock() })
  const [target, setTarget] = useState<ReorderTarget | 'new' | null>(null)
  const rows = filterByChannel(q.data ?? [], channel)
  const drafts = buildReplenishmentDrafts(rows)
  const source = defaultReplenishmentSource(locations.data ?? [])

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Items below their reorder level at your locations.</p>
        <div className="flex flex-wrap gap-2">
          {canRequest &&
            drafts
              .filter((d) => d.items.length > 0)
              .map((d) => (
                <Button
                  key={d.toWarehouseId}
                  variant="outline"
                  onClick={() =>
                    onRequestTransfer({
                      fromWarehouseId: source,
                      toWarehouseId: d.toWarehouseId,
                      items: d.items,
                      notes: `Replenishment for ${d.toName}${d.meterRowsSkipped ? ` (also low on ${d.meterRowsSkipped} fabric item(s) — add rolls)` : ''}`,
                    })
                  }
                >
                  <Truck aria-hidden /> Create replenishment request{drafts.length > 1 ? ` — ${d.toName}` : ''}
                </Button>
              ))}
          {canSet && (
            <Button variant="outline" onClick={() => setTarget('new')}>
              <Plus aria-hidden /> Set reorder level
            </Button>
          )}
        </div>
      </div>
      <QueryState isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
        {rows.length === 0 ? (
          <EmptyState title="Nothing is low on stock" description="Set reorder levels per product and location to be warned before stock runs out." />
        ) : (
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Location</TableHead>
                  <TableHead>Product</TableHead>
                  <TableHead>SKU</TableHead>
                  <TableHead>Size</TableHead>
                  <TableHead className="text-right">Current</TableHead>
                  <TableHead className="text-right">Minimum</TableHead>
                  <TableHead className="text-right">Shortfall</TableHead>
                  {canSet && (
                    <TableHead className="text-right">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={`${r.variantId}:${r.warehouseId}`} data-sku={r.sku} data-warehouse={r.locationName}>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {r.locationName}
                        <LocationTypeBadge type={r.locationType} />
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="max-w-56 truncate">{r.productName}</div>
                      {r.brandName && <div className="text-xs text-muted-foreground">{r.brandName}</div>}
                    </TableCell>
                    <TableCell className="font-mono text-xs">{r.sku}</TableCell>
                    <TableCell>{r.size ?? '—'}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatStock(r.quantity, r.uom)}</TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">{formatStock(r.minQuantity, r.uom)}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums text-destructive">{formatStock(shortfallOf(r), r.uom)}</TableCell>
                    {canSet && (
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Change reorder level of ${r.sku} at ${r.locationName}`}
                          onClick={() =>
                            setTarget({
                              variantId: r.variantId,
                              sku: r.sku,
                              productName: r.productName,
                              uom: r.uom,
                              warehouseId: r.warehouseId,
                              locationName: r.locationName,
                              current: r.minQuantity,
                            })
                          }
                        >
                          <BellRing aria-hidden /> Change level
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </QueryState>
      <ReorderLevelDialog target={target} onClose={() => setTarget(null)} />
    </div>
  )
}
