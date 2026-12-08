import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { NativeSelect } from '@/components/common/NativeSelect'
import { EmptyState, QueryState } from '@/components/common/QueryState'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useApi } from '@/data/api-context'
import { formatDateTime, formatStock } from '@/lib/format'

import { inventoryKeys } from './queries'
import { MovementTypeBadge, SignedDelta } from './ui'

// Meter stock only ever moves with a roll; movements without a roll are piece items.
const qty = (v: number, rollCode: string | null) => formatStock(v, rollCode ? 'meter' : 'piece')

export function MovementsTab() {
  const api = useApi()
  const [limit, setLimit] = useState(200)
  const filters = { limit }
  const q = useQuery({ queryKey: inventoryKeys.movements(filters), queryFn: () => api.inventory.movements(filters) })

  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Stock journal — every receipt, sale, transfer, adjustment and damage, newest first.</p>
        <NativeSelect className="w-40" aria-label="Number of movements" value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
          {[100, 200, 500, 1000].map((n) => (
            <option key={n} value={n}>
              Last {n}
            </option>
          ))}
        </NativeSelect>
      </div>
      <QueryState isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
        {q.data?.length === 0 ? (
          <EmptyState title="No stock movements yet" />
        ) : (
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Time</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Product</TableHead>
                  <TableHead>Warehouse</TableHead>
                  <TableHead>Roll</TableHead>
                  <TableHead className="text-right">Change</TableHead>
                  <TableHead className="text-right">Balance after</TableHead>
                  <TableHead>Reason</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {q.data?.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(m.createdAt)}</TableCell>
                    <TableCell>
                      <MovementTypeBadge type={m.type} />
                    </TableCell>
                    <TableCell>
                      <div className="max-w-56 truncate">{m.productName}</div>
                      <div className="font-mono text-xs text-muted-foreground">{m.sku}</div>
                    </TableCell>
                    <TableCell>{m.warehouseName}</TableCell>
                    <TableCell className="font-mono text-xs">{m.rollCode ?? '—'}</TableCell>
                    <TableCell className="text-right">
                      <SignedDelta value={m.delta}>{qty(Math.abs(m.delta), m.rollCode)}</SignedDelta>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{qty(m.balanceAfter, m.rollCode)}</TableCell>
                    <TableCell className="max-w-64 truncate text-muted-foreground" title={m.reason ?? undefined}>
                      {m.reason ?? '—'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </QueryState>
    </div>
  )
}
