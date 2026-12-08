import { useQuery } from '@tanstack/react-query'

import { EmptyState, QueryState } from '@/components/common/QueryState'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { useApi } from '@/data/api-context'
import type { Roll } from '@/data/models'
import { formatDateTime, formatStock } from '@/lib/format'

import { inventoryKeys } from './queries'
import { MovementTypeBadge, SignedDelta } from './ui'

/** Movement history (journal) for one roll. */
export function RollMovementsSheet({ roll, onClose }: { roll: Roll | null; onClose: () => void }) {
  const api = useApi()
  const filters = { rollId: roll?.id ?? '', limit: 200 }
  const q = useQuery({
    queryKey: inventoryKeys.movements(filters),
    queryFn: () => api.inventory.movements(filters),
    enabled: roll !== null,
  })
  return (
    <Sheet open={roll !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>
            Movements — <span className="font-mono">{roll?.rollCode}</span>
          </SheetTitle>
          <SheetDescription>
            {roll?.productName} · {roll?.sku} · {roll?.warehouseName}
          </SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-4">
          <QueryState isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
            {q.data?.length === 0 ? (
              <EmptyState title="No movements recorded" />
            ) : (
              <ol className="grid gap-2">
                {q.data?.map((m) => (
                  <li key={m.id} className="rounded-md border p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <MovementTypeBadge type={m.type} />
                      <span className="text-xs text-muted-foreground">{formatDateTime(m.createdAt)}</span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
                      <SignedDelta value={m.delta}>{formatStock(Math.abs(m.delta), 'meter')}</SignedDelta>
                      <span className="text-muted-foreground">
                        Balance <span className="tabular-nums text-foreground">{formatStock(m.balanceAfter, 'meter')}</span>
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">{m.warehouseName}</p>
                    {m.reason && <p className="mt-1 text-xs">Reason: {m.reason}</p>}
                  </li>
                ))}
              </ol>
            )}
          </QueryState>
        </div>
      </SheetContent>
    </Sheet>
  )
}
