import { useQuery } from '@tanstack/react-query'
import { ClipboardCheck } from 'lucide-react'
import { useState } from 'react'

import { NativeSelect } from '@/components/common/NativeSelect'
import { EmptyState, QueryState } from '@/components/common/QueryState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useApi } from '@/data/api-context'
import type { StockLevel } from '@/data/models'
import { useAuth } from '@/features/auth/use-auth'
import { formatStock } from '@/lib/format'

import { AdjustPieceDialog } from './PieceDialogs'
import { inventoryKeys, useWarehouses } from './queries'

export function StockLevelsTab() {
  const api = useApi()
  const { can } = useAuth()
  const canAdjust = can('inventory.adjust')
  const warehouses = useWarehouses()
  const [warehouseId, setWarehouseId] = useState('')
  const [search, setSearch] = useState('')
  const [adjusting, setAdjusting] = useState<StockLevel | null>(null)
  const levels = useQuery({
    queryKey: inventoryKeys.stockLevels(warehouseId || undefined),
    queryFn: () => api.inventory.stockLevels(warehouseId || undefined),
  })
  const term = search.trim().toLowerCase()
  const list = (levels.data ?? []).filter((l) => !term || l.sku.toLowerCase().includes(term) || l.productName.toLowerCase().includes(term))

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
        <NativeSelect className="w-56" aria-label="Stock levels warehouse" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
          <option value="">All warehouses</option>
          {warehouses.data?.map((w) => (
            <option key={w.id} value={w.id}>
              {w.code} — {w.name}
            </option>
          ))}
        </NativeSelect>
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
                  <TableHead>Warehouse</TableHead>
                  <TableHead>Unit</TableHead>
                  <TableHead className="text-right">Quantity</TableHead>
                  <TableHead className="text-right">Rolls</TableHead>
                  <TableHead className="text-right">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.map((l) => (
                  <TableRow key={`${l.variantId}:${l.warehouseId}`} data-sku={l.sku}>
                    <TableCell>
                      <div>{l.productName}</div>
                      <div className="font-mono text-xs text-muted-foreground">{l.sku}</div>
                    </TableCell>
                    <TableCell>{l.warehouseName}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{l.uom === 'meter' ? 'Meters' : 'Pieces'}</Badge>
                    </TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{formatStock(l.quantity, l.uom)}</TableCell>
                    <TableCell className="text-right tabular-nums">{l.uom === 'meter' ? (l.rollCount ?? 0) : '—'}</TableCell>
                    <TableCell className="text-right">
                      {canAdjust && l.uom === 'piece' && (
                        <Button size="sm" variant="outline" onClick={() => setAdjusting(l)} aria-label={`Adjust count of ${l.sku} in ${l.warehouseName}`}>
                          <ClipboardCheck aria-hidden /> Adjust count
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </QueryState>
      <AdjustPieceDialog level={adjusting} onClose={() => setAdjusting(null)} />
    </div>
  )
}
