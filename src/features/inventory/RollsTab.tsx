import { useQuery } from '@tanstack/react-query'
import { History, Ruler, Search, Tag, TriangleAlert } from 'lucide-react'
import { useState, type ReactNode } from 'react'

import { NativeSelect } from '@/components/common/NativeSelect'
import { EmptyState, QueryState } from '@/components/common/QueryState'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useApi } from '@/data/api-context'
import type { Roll, RollStatus } from '@/data/models'
import { useAuth } from '@/features/auth/use-auth'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { formatDate, formatStock } from '@/lib/format'
import { cn } from '@/lib/utils'

import { ROLL_STATUS_LABELS } from './labels'
import { indiaDate, inventoryKeys, useWarehouses } from './queries'
import { AdjustRollDialog, RecordDamageDialog } from './RollActionDialogs'
import { RollMovementsSheet } from './RollMovementsSheet'
import { RemainingBar, RollStatusBadge, ToggleChip } from './ui'

const ALL_STATUSES: RollStatus[] = ['available', 'remnant', 'depleted', 'damaged']

function RowAction({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <Button type="button" variant="ghost" size="icon-sm" title={label} aria-label={label} onClick={onClick} disabled={disabled}>
      {children}
    </Button>
  )
}

export function RollsTab({ onPrintLabel }: { onPrintLabel: (roll: Roll) => void }) {
  const api = useApi()
  const { can } = useAuth()
  const canAdjust = can('inventory.adjust')
  const warehouses = useWarehouses()
  const [search, setSearch] = useState('')
  const [warehouseId, setWarehouseId] = useState('')
  const [statuses, setStatuses] = useState<RollStatus[]>(['available', 'remnant'])
  const term = useDebouncedValue(search.trim(), 300)
  const filters = { search: term, warehouseId: warehouseId || undefined, statuses: statuses.length ? statuses : ALL_STATUSES, limit: 500 }
  const rolls = useQuery({ queryKey: inventoryKeys.rolls(filters), queryFn: () => api.inventory.listRolls(filters) })

  const [damageRoll, setDamageRoll] = useState<Roll | null>(null)
  const [adjustRoll, setAdjustRoll] = useState<Roll | null>(null)
  const [historyRoll, setHistoryRoll] = useState<Roll | null>(null)

  const toggleStatus = (s: RollStatus) => setStatuses((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]))
  const list = rolls.data ?? []
  const totalMeters = list.filter((r) => r.status === 'available' || r.status === 'remnant').reduce((s, r) => s + r.remainingLength, 0)

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            className="pl-8"
            placeholder="Search roll code, SKU or product"
            aria-label="Search rolls"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <NativeSelect className="w-56" aria-label="Filter by warehouse" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
          <option value="">All warehouses</option>
          {warehouses.data?.map((w) => (
            <option key={w.id} value={w.id}>
              {w.code} — {w.name}
            </option>
          ))}
        </NativeSelect>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Roll status">
          {ALL_STATUSES.map((s) => (
            <ToggleChip key={s} pressed={statuses.includes(s)} onToggle={() => toggleStatus(s)}>
              {ROLL_STATUS_LABELS[s]}
            </ToggleChip>
          ))}
        </div>
      </div>

      <QueryState isLoading={rolls.isLoading} error={rolls.error} onRetry={() => void rolls.refetch()}>
        {list.length === 0 ? (
          <EmptyState title="No rolls found" description="Try a different search, warehouse or status filter." />
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              {list.length} roll{list.length === 1 ? '' : 's'}
              {list.length >= 500 && ' (first 500 shown — refine the filters)'} · sellable{' '}
              <span className="font-medium text-foreground tabular-nums">{formatStock(totalMeters, 'meter')}</span>
            </p>
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Roll code</TableHead>
                    <TableHead>Product</TableHead>
                    <TableHead>Warehouse</TableHead>
                    <TableHead className="text-right">Original</TableHead>
                    <TableHead className="text-right">Remaining</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Received</TableHead>
                    <TableHead className="text-right">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {list.map((r) => (
                    <TableRow key={r.id} data-roll-code={r.rollCode} className={cn(r.status === 'remnant' && 'bg-amber-50/60 dark:bg-amber-950/20')}>
                      <TableCell className="font-mono font-medium">{r.rollCode}</TableCell>
                      <TableCell>
                        <div className="max-w-56 truncate">{r.productName}</div>
                        <div className="font-mono text-xs text-muted-foreground">{r.sku}</div>
                      </TableCell>
                      <TableCell>
                        {r.warehouseName}
                        {r.locationCode && <div className="text-xs text-muted-foreground">Loc. {r.locationCode}</div>}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">{formatStock(r.originalLength, 'meter')}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex flex-col items-end gap-1">
                          <span className="font-medium tabular-nums">{formatStock(r.remainingLength, 'meter')}</span>
                          <RemainingBar remaining={r.remainingLength} original={r.originalLength} />
                        </div>
                      </TableCell>
                      <TableCell>
                        <RollStatusBadge status={r.status} />
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{formatDate(indiaDate(r.receivedAt))}</TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-0.5">
                          {canAdjust && (
                            <>
                              <RowAction
                                label={`Record damage on ${r.rollCode}`}
                                onClick={() => setDamageRoll(r)}
                                disabled={r.status === 'damaged' || r.status === 'depleted'}
                              >
                                <TriangleAlert aria-hidden />
                              </RowAction>
                              <RowAction label={`Adjust remaining length of ${r.rollCode}`} onClick={() => setAdjustRoll(r)} disabled={r.status === 'damaged'}>
                                <Ruler aria-hidden />
                              </RowAction>
                            </>
                          )}
                          <RowAction label={`View movements of ${r.rollCode}`} onClick={() => setHistoryRoll(r)}>
                            <History aria-hidden />
                          </RowAction>
                          <RowAction label={`Print label for ${r.rollCode}`} onClick={() => onPrintLabel(r)}>
                            <Tag aria-hidden />
                          </RowAction>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </QueryState>

      <RecordDamageDialog roll={damageRoll} onClose={() => setDamageRoll(null)} />
      <AdjustRollDialog roll={adjustRoll} onClose={() => setAdjustRoll(null)} />
      <RollMovementsSheet roll={historyRoll} onClose={() => setHistoryRoll(null)} />
    </div>
  )
}
