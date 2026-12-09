import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'

import { NativeSelect } from '@/components/common/NativeSelect'
import { EmptyState, QueryState } from '@/components/common/QueryState'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useApi } from '@/data/api-context'
import { todayInIndia } from '@/domain/dates'
import { formatDate } from '@/lib/format'

import { csvMeters, csvPieces, typeLabel } from './csv'
import { reportKeys } from './queries'
import { formatMonth, groupTransfersByMonth, OPEN_TRANSFER_STATUSES } from './report-logic'
import { CsvButton, LocationTypeBadge, MetersCell, NumHead, PiecesCell, ReportSection } from './report-ui'

/** First day of the month `monthsBack` months before today's (India) month. */
function monthStart(today: string, monthsBack: number): string {
  const y = Number(today.slice(0, 4))
  const m = Number(today.slice(5, 7)) - 1 - monthsBack
  const d = new Date(Date.UTC(y, m, 1))
  return d.toISOString().slice(0, 10)
}

const STATUS_LABEL: Record<string, string> = { requested: 'Requested', approved: 'Approved', dispatched: 'Dispatched (in transit)' }

export function TransfersReport() {
  const api = useApi()
  const [months, setMonths] = useState('6')
  const since = monthStart(todayInIndia(), Number(months) - 1)
  const transfers = useQuery({ queryKey: reportKeys.transfers(since), queryFn: () => api.transfers.list({ since, limit: 2000 }) })
  const byMonth = useMemo(() => groupTransfersByMonth(transfers.data ?? []), [transfers.data])
  const open = (transfers.data ?? []).filter((t) => OPEN_TRANSFER_STATUSES.includes(t.status))

  return (
    <div className="grid gap-4">
      <ReportSection
        title="Monthly transfers"
        description="Received transfers per month (warehouse → retail replenishment shown separately) plus transfers still open. Rejected and cancelled transfers are excluded."
        actions={
          <>
            <NativeSelect className="w-40" aria-label="Transfer period" value={months} onChange={(e) => setMonths(e.target.value)}>
              <option value="3">Last 3 months</option>
              <option value="6">Last 6 months</option>
              <option value="12">Last 12 months</option>
            </NativeSelect>
            <CsvButton
              name="monthly-transfers"
              headers={['Month', 'Received transfers', 'Warehouse→retail meters', 'Warehouse→retail pieces', 'Other received meters', 'Other received pieces', 'Open transfers', 'Open meters', 'Open pieces']}
              rows={() =>
                byMonth.map((m) => [
                  m.month,
                  m.receivedCount,
                  csvMeters(m.receivedToRetail.meters),
                  csvPieces(m.receivedToRetail.pieces),
                  csvMeters(m.receivedOther.meters),
                  csvPieces(m.receivedOther.pieces),
                  m.openCount,
                  csvMeters(m.openQuantity.meters),
                  csvPieces(m.openQuantity.pieces),
                ])
              }
              disabled={byMonth.length === 0}
            />
          </>
        }
      >
        <QueryState isLoading={transfers.isLoading} error={transfers.error} onRetry={() => void transfers.refetch()}>
          {byMonth.length === 0 ? (
            <EmptyState title="No transfers in this period" />
          ) : (
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead rowSpan={2}>Month</TableHead>
                    <TableHead rowSpan={2} className="text-right">Received</TableHead>
                    <TableHead colSpan={2} className="text-center">Warehouse → retail (received)</TableHead>
                    <TableHead colSpan={2} className="text-center">Other directions (received)</TableHead>
                    <TableHead rowSpan={2} className="text-right">Open</TableHead>
                    <TableHead colSpan={2} className="text-center">Open quantity</TableHead>
                  </TableRow>
                  <TableRow>
                    <NumHead>Meters</NumHead>
                    <NumHead>Pieces</NumHead>
                    <NumHead>Meters</NumHead>
                    <NumHead>Pieces</NumHead>
                    <NumHead>Meters</NumHead>
                    <NumHead>Pieces</NumHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {byMonth.map((m) => (
                    <TableRow key={m.month}>
                      <TableCell className="font-medium">{formatMonth(m.month)}</TableCell>
                      <TableCell className="text-right tabular-nums">{m.receivedCount}</TableCell>
                      <MetersCell value={m.receivedToRetail.meters} />
                      <PiecesCell value={m.receivedToRetail.pieces} />
                      <MetersCell value={m.receivedOther.meters} />
                      <PiecesCell value={m.receivedOther.pieces} />
                      <TableCell className="text-right tabular-nums">{m.openCount}</TableCell>
                      <MetersCell value={m.openQuantity.meters} />
                      <PiecesCell value={m.openQuantity.pieces} />
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </QueryState>
      </ReportSection>

      <ReportSection
        title="Open transfers"
        description="Requested, approved or dispatched transfers that have not been received yet."
        actions={
          <CsvButton
            name="open-transfers"
            headers={['Transfer', 'Date', 'Status', 'From', 'From type', 'To', 'To type', 'Meters', 'Pieces']}
            rows={() => open.map((t) => [t.transferNumber, t.transferDate, t.status, t.fromName, typeLabel(t.fromType), t.toName, typeLabel(t.toType), csvMeters(t.totalMeters), csvPieces(t.totalPieces)])}
            disabled={open.length === 0}
          />
        }
      >
        {open.length === 0 ? (
          <p className="text-sm text-muted-foreground">No open transfers.</p>
        ) : (
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Transfer</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>From → to</TableHead>
                  <NumHead>Meters</NumHead>
                  <NumHead>Pieces</NumHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {open.map((t) => (
                  <TableRow key={t.id}>
                    <TableCell className="font-mono text-xs">{t.transferNumber}</TableCell>
                    <TableCell>{formatDate(t.transferDate)}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{STATUS_LABEL[t.status] ?? t.status}</Badge>
                    </TableCell>
                    <TableCell>
                      <span className="inline-flex flex-wrap items-center gap-1">
                        {t.fromName} <LocationTypeBadge type={t.fromType} /> → {t.toName} <LocationTypeBadge type={t.toType} />
                      </span>
                    </TableCell>
                    <MetersCell value={t.totalMeters} />
                    <PiecesCell value={t.totalPieces} />
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </ReportSection>
    </div>
  )
}
