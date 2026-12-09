import { useQuery } from '@tanstack/react-query'
import { BellRing, ClipboardCheck } from 'lucide-react'
import { useState } from 'react'

import { EmptyState, QueryState } from '@/components/common/QueryState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useApi } from '@/data/api-context'
import type { StockLevel } from '@/data/models'
import { useAuth } from '@/features/auth/use-auth'
import { formatStock } from '@/lib/format'
import { cn } from '@/lib/utils'

import { channelWarehouseId, filterByChannel, type ChannelFilter } from './channels'
import { AdjustPieceDialog } from './PieceDialogs'
import { inventoryKeys } from './queries'
import { ReorderLevelDialog, type ReorderTarget } from './ReorderLevelDialog'
import { LocationTypeBadge } from './ui'

export function StockLevelsTab({ channel }: { channel: ChannelFilter }) {
  const api = useApi()
  const { can } = useAuth()
  const canAdjust = can('inventory.adjust')
  const canSetReorder = can('inventory.adjust') || can('warehouses.manage')
  const [search, setSearch] = useState('')
  const [adjusting, setAdjusting] = useState<StockLevel | null>(null)
  const [reorderTarget, setReorderTarget] = useState<ReorderTarget | null>(null)
  const warehouseId = channelWarehouseId(channel)
  const levels = useQuery({
    queryKey: inventoryKeys.stockLevels(warehouseId),
    queryFn: () => api.inventory.stockLevels(warehouseId),
  })
  const reorder = useQuery({ queryKey: inventoryKeys.reorderLevels, queryFn: () => api.reorder.list() })
  const minOf = new Map((reorder.data ?? []).map((r) => [`${r.variantId}:${r.warehouseId}`, r.minQuantity]))
  const term = search.trim().toLowerCase()
  const list = filterByChannel(levels.data ?? [], channel).filter(
    (l) => !term || l.sku.toLowerCase().includes(term) || l.productName.toLowerCase().includes(term),
  )

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <Input
          className="min-w-56 flex-1"
          placeholder="Filter by product or SKU"
          aria-label="Filter stock levels"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      <QueryState isLoading={levels.isLoading} error={levels.error} onRetry={() => void levels.refetch()}>
        {list.length === 0 ? (
          <EmptyState title="No stock" description="Receive rolls or pieces to see stock levels here." />
        ) : (
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead>Location</TableHead>
                  <TableHead>Unit</TableHead>
                  <TableHead className="text-right">Quantity</TableHead>
                  <TableHead className="text-right">Rolls</TableHead>
                  <TableHead className="text-right">Reorder at</TableHead>
                  <TableHead className="text-right">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.map((l) => {
                  const min = minOf.get(`${l.variantId}:${l.warehouseId}`)
                  const low = min !== undefined && l.quantity < min
                  return (
                    <TableRow key={`${l.variantId}:${l.warehouseId}`} data-sku={l.sku} data-warehouse={l.warehouseName}>
                      <TableCell>
                        <div>{l.productName}</div>
                        <div className="font-mono text-xs text-muted-foreground">{l.sku}</div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {l.warehouseName}
                          <LocationTypeBadge type={l.locationType} />
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">{l.uom === 'meter' ? 'Meters' : 'Pieces'}</Badge>
                      </TableCell>
                      <TableCell className={cn('text-right font-medium tabular-nums', low && 'text-destructive')}>{formatStock(l.quantity, l.uom)}</TableCell>
                      <TableCell className="text-right tabular-nums">{l.uom === 'meter' ? (l.rollCount ?? 0) : '—'}</TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">{min === undefined ? '—' : formatStock(min, l.uom)}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          {canSetReorder && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                setReorderTarget({
                                  variantId: l.variantId,
                                  sku: l.sku,
                                  productName: l.productName,
                                  uom: l.uom,
                                  warehouseId: l.warehouseId,
                                  locationName: l.warehouseName,
                                  current: min ?? null,
                                })
                              }
                              aria-label={`Set reorder level of ${l.sku} at ${l.warehouseName}`}
                            >
                              <BellRing aria-hidden /> Reorder level
                            </Button>
                          )}
                          {canAdjust && l.uom === 'piece' && (
                            <Button size="sm" variant="outline" onClick={() => setAdjusting(l)} aria-label={`Adjust count of ${l.sku} in ${l.warehouseName}`}>
                              <ClipboardCheck aria-hidden /> Adjust count
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </QueryState>
      <AdjustPieceDialog level={adjusting} onClose={() => setAdjusting(null)} />
      <ReorderLevelDialog target={reorderTarget} onClose={() => setReorderTarget(null)} />
    </div>
  )
}
