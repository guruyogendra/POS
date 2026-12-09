import { useQuery } from '@tanstack/react-query'
import { History, Ruler, Search, Tag, TriangleAlert } from 'lucide-react'
import { useState, type ReactNode } from 'react'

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

import { channelWarehouseId, filterByChannel, type ChannelFilter } from './channels'
import { ROLL_STATUS_LABELS } from './labels'
import { indiaDate, inventoryKeys } from './queries'
import { AdjustRollDialog, RecordDamageDialog } from './RollActionDialogs'
import { RollMovementsSheet } from './RollMovementsSheet'
import { LocationTypeBadge, RemainingBar, RollStatusBadge, ToggleChip } from './ui'

const ALL_STATUSES: RollStatus[] = ['available', 'remnant', 'in_transit', 'depleted', 'damaged']
const SELLABLE: RollStatus[] = ['available', 'remnant']

function RowAction({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <Button type="button" variant="ghost" size="icon-sm" title={label} aria-label={label} onClick={onClick} disabled={disabled}>
      {children}
    </Button>
  )
}

export function RollsTab({ channel, onPrintLabel }: { channel: ChannelFilter; onPrintLabel: (roll: Roll) => void }) {
  const api = useApi()
  const { can } = useAuth()
  const canAdjust = can('inventory.adjust')
  const [search, setSearch] = useState('')
  const [statuses, setStatuses] = useState<RollStatus[]>(['available', 'remnant', 'in_transit'])
  const term = useDebouncedValue(search.trim(), 300)
  const filters = { search: term, warehouseId: channelWarehouseId(channel), statuses: statuses.length ? statuses : ALL_STATUSES, limit: 500 }
  const rolls = useQuery({ queryKey: inventoryKeys.rolls(filters), queryFn: () => api.inventory.listRolls(filters) })

  const [damageRoll, setDamageRoll] = useState<Roll | null>(null)
  const [adjustRoll, setAdjustRoll] = useState<Roll | null>(null)
  const [historyRoll, setHistoryRoll] = useState<Roll | null>(null)

  const toggleStatus = (s: RollStatus) => setStatuses((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]))
  const list = filterByChannel(rolls.data ?? [], channel)
  const totalMeters = list.filter((r) => SELLABLE.includes(r.status)).reduce((s, r) => s + r.remainingLength, 0)
  const inTransit = list.filter((r) => r.status === 'in_transit')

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
          <EmptyState title="No rolls found" description="Try a different search, location or status filter." />
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              {list.length} roll{list.length === 1 ? '' : 's'}
              {list.length >= 500 && ' (first 500 shown — refine the filters)'} · sellable{' '}
              <span className="font-medium text-foreground tabular-nums">{formatStock(totalMeters, 'meter')}</span>
              {inTransit.length > 0 && (
                <>
                  {' '}
                  · in transit (not sellable){' '}
                  <span className="font-medium text-sky-800 tabular-nums dark:text-sky-200">
                    {inTransit.length} roll{inTransit.length === 1 ? '' : 's'}, {formatStock(inTransit.reduce((s, r) => s + r.remainingLength, 0), 'meter')}
                  </span>
                </>
              )}
            </p>
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Roll code</TableHead>
                    <TableHead>Product</TableHead>
                    <TableHead>Location</TableHead>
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
                    <TableRow key={r.id} data-roll-code={r.rollCode} className={cn(
                        r.status === 'remnant' && 'bg-amber-50/60 dark:bg-amber-950/20',
                        r.status === 'in_transit' && 'bg-sky-50/70 text-muted-foreground italic dark:bg-sky-950/20',
                      )}
                      data-status={r.status}
                    >
                      <TableCell className="font-mono font-medium">{r.rollCode}</TableCell>
                      <TableCell>
                        <div className="max-w-56 truncate">{r.productName}</div>
                        <div className="font-mono text-xs text-muted-foreground">{r.sku}</div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {r.warehouseName}
                          <LocationTypeBadge type={r.locationType} />
                        </div>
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
                        {r.status === 'in_transit' && <div className="mt-1 text-xs not-italic">Not sellable</div>}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{formatDate(indiaDate(r.receivedAt))}</TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-0.5">
                          {canAdjust && (
                            <>
                              <RowAction
                                label={`Record damage on ${r.rollCode}`}
                                onClick={() => setDamageRoll(r)}
                                disabled={r.status === 'damaged' || r.status === 'depleted' || r.status === 'in_transit'}
                              >
                                <TriangleAlert aria-hidden />
                              </RowAction>
                              <RowAction label={`Adjust remaining length of ${r.rollCode}`} onClick={() => setAdjustRoll(r)}
                                disabled={r.status === 'damaged' || r.status === 'in_transit'}
                              >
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
