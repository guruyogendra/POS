import { useQuery } from '@tanstack/react-query'
import { ArrowRight } from 'lucide-react'
import { useState } from 'react'

import { FormField } from '@/components/common/FormField'
import { NativeSelect } from '@/components/common/NativeSelect'
import { EmptyState, QueryState } from '@/components/common/QueryState'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useApi } from '@/data/api-context'
import type { TransferStatus } from '@/data/models'
import { formatDate, formatStock } from '@/lib/format'

import { transferMatchesChannel, type ChannelFilter } from './channels'
import { inventoryKeys } from './queries'
import { filterByMonth, monthRange, TRANSFER_STATUS_LABELS, TRANSFER_STATUSES } from './transfers'
import { LocationCell, TransferStatusBadge } from './ui'

const OPEN: TransferStatus[] = ['requested', 'approved', 'dispatched']

export function TransfersTab({ channel, onOpen }: { channel: ChannelFilter; onOpen: (transferId: string) => void }) {
  const api = useApi()
  // '' = all, 'open' = requested/approved/dispatched, otherwise one status
  const [status, setStatus] = useState<string>('')
  const [month, setMonth] = useState('')
  const statuses = status === 'open' ? OPEN : status ? [status as TransferStatus] : undefined
  const since = monthRange(month)?.since
  const filters = { status: statuses, since }
  const q = useQuery({ queryKey: inventoryKeys.transfers(filters), queryFn: () => api.transfers.list(filters) })
  const rows = filterByMonth(q.data ?? [], month).filter((t) => transferMatchesChannel(channel, t))

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <FormField label="Status" htmlFor="trf-status">
          <NativeSelect id="trf-status" className="w-48" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            <option value="open">Open (not yet received)</option>
            {TRANSFER_STATUSES.map((s) => (
              <option key={s} value={s}>
                {TRANSFER_STATUS_LABELS[s]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label="Month" htmlFor="trf-month">
          <div className="flex gap-1">
            <Input id="trf-month" type="month" className="w-44" value={month} onChange={(e) => setMonth(e.target.value)} />
            {month && (
              <Button type="button" variant="ghost" size="sm" className="h-9" onClick={() => setMonth('')}>
                All months
              </Button>
            )}
          </div>
        </FormField>
      </div>
      <QueryState isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
        {rows.length === 0 ? (
          <EmptyState title="No transfers" description="Transfer requests between your locations appear here." />
        ) : (
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Reference</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>From → To</TableHead>
                  <TableHead className="text-right">Items</TableHead>
                  <TableHead>Requested by</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((t) => (
                  <TableRow key={t.id} data-transfer={t.transferNumber} className="cursor-pointer" onClick={() => onOpen(t.id)}>
                    <TableCell>
                      <button
                        type="button"
                        className="font-mono font-medium underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none"
                        onClick={(e) => {
                          e.stopPropagation()
                          onOpen(t.id)
                        }}
                      >
                        {t.transferNumber}
                      </button>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{formatDate(t.transferDate)}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <LocationCell name={t.fromName} type={t.fromType} />
                        <ArrowRight className="size-3.5 text-muted-foreground" aria-label="to" />
                        <LocationCell name={t.toName} type={t.toType} />
                      </div>
                    </TableCell>
                    <TableCell className="text-right text-sm tabular-nums">
                      <div>
                        {t.itemCount} item{t.itemCount === 1 ? '' : 's'}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {t.totalMeters > 0 && formatStock(t.totalMeters, 'meter')}
                        {t.totalMeters > 0 && t.totalPieces > 0 && ' · '}
                        {t.totalPieces > 0 && formatStock(t.totalPieces, 'piece')}
                      </div>
                    </TableCell>
                    <TableCell>{t.requestedByName ?? '—'}</TableCell>
                    <TableCell>
                      <TransferStatusBadge status={t.status} />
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
