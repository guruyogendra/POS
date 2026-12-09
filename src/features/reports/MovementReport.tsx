import { useState } from 'react'

import { FormField } from '@/components/common/FormField'
import { NativeSelect } from '@/components/common/NativeSelect'
import { EmptyState, QueryState } from '@/components/common/QueryState'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { StockMovement } from '@/data/models'
import { addDays, todayInIndia } from '@/domain/dates'
import { formatDateTime, formatStock } from '@/lib/format'

import { csvMeters, csvPieces, typeLabel } from './csv'
import { MOVEMENT_LIMIT, useMovements, useMyLocations } from './queries'
import { ADJUSTMENT_TYPES, DAMAGE_TYPES, sumMovements } from './report-logic'
import { CsvButton, LocationTypeBadge, NumHead, QtySplitText, ReportSection } from './report-ui'

const TYPE_LABEL: Partial<Record<StockMovement['type'], string>> = {
  adjustment_increase: 'Count increase',
  adjustment_decrease: 'Count decrease',
  damage: 'Damaged',
}

const signed = (v: number, uom: StockMovement['uom']) => `${v > 0 ? '+' : ''}${formatStock(v, uom)}`

export function MovementReport({ kind }: { kind: 'adjustment' | 'damage' }) {
  const today = todayInIndia()
  const [from, setFrom] = useState(addDays(today, -30))
  const [to, setTo] = useState(today)
  const [warehouseId, setWarehouseId] = useState('')
  const locations = useMyLocations()
  const types = kind === 'damage' ? DAMAGE_TYPES : ADJUSTMENT_TYPES
  const movements = useMovements(types, from || addDays(today, -30), warehouseId)
  // Upper bound is applied in India time on the client.
  const rows = (movements.data ?? []).filter((m) => !to || todayInIndia(new Date(m.createdAt)) <= to)
  const total = sumMovements(rows)
  const title = kind === 'damage' ? 'Damaged stock' : 'Stock adjustments'
  const prefix = `${from}-${to}`

  return (
    <ReportSection
      title={title}
      description={
        kind === 'damage'
          ? 'Stock written off as damaged, with the reason recorded at the time.'
          : 'Stock count corrections (increases and decreases), with the reason recorded at the time.'
      }
      actions={
        <CsvButton
          name={`${kind === 'damage' ? 'damaged-stock' : 'adjustments'}-${prefix}`}
          headers={['Date/time', 'Location', 'Type', 'SKU', 'Product', 'Roll', 'Movement', 'Unit', 'Change meters', 'Change pieces', 'Reason']}
          rows={() =>
            rows.map((m) => [
              formatDateTime(m.createdAt),
              m.warehouseName,
              typeLabel(m.locationType),
              m.sku,
              m.productName,
              m.rollCode,
              TYPE_LABEL[m.type] ?? m.type,
              m.uom,
              m.uom === 'meter' ? csvMeters(m.delta) : '',
              m.uom === 'piece' ? csvPieces(m.delta) : '',
              m.reason,
            ])
          }
          disabled={rows.length === 0}
        />
      }
    >
      <div className="grid gap-4">
        <div className="flex flex-wrap items-end gap-3">
          <FormField label="From" htmlFor={`${kind}-from`}>
            <Input id={`${kind}-from`} type="date" className="w-44" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
          </FormField>
          <FormField label="To" htmlFor={`${kind}-to`}>
            <Input id={`${kind}-to`} type="date" className="w-44" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
          </FormField>
          <FormField label="Location" htmlFor={`${kind}-location`}>
            <NativeSelect id={`${kind}-location`} className="w-60" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
              <option value="">All my locations</option>
              {locations.data?.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} ({typeLabel(l.locationType)})
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <div className="ml-auto text-sm">
            <span className="text-muted-foreground">{kind === 'damage' ? 'Total damaged' : 'Net change'}: </span>
            <span className="inline-block align-top font-medium">
              <QtySplitText value={total} />
            </span>
          </div>
        </div>
        <QueryState isLoading={movements.isLoading} error={movements.error} onRetry={() => void movements.refetch()}>
          {rows.length === 0 ? (
            <EmptyState title={kind === 'damage' ? 'No damaged stock recorded' : 'No adjustments recorded'} description="Try a wider date range or another location." />
          ) : (
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Location</TableHead>
                    <TableHead>Product</TableHead>
                    {kind === 'adjustment' && <TableHead>Type</TableHead>}
                    <NumHead>Change</NumHead>
                    <TableHead>Reason</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((m) => (
                    <TableRow key={m.id}>
                      <TableCell className="whitespace-nowrap">{formatDateTime(m.createdAt)}</TableCell>
                      <TableCell>
                        <div>{m.warehouseName}</div>
                        <LocationTypeBadge type={m.locationType} />
                      </TableCell>
                      <TableCell>
                        <div className="font-medium">{m.productName}</div>
                        <div className="font-mono text-xs text-muted-foreground">
                          {m.sku}
                          {m.rollCode && ` · roll ${m.rollCode}`}
                        </div>
                      </TableCell>
                      {kind === 'adjustment' && <TableCell>{TYPE_LABEL[m.type] ?? m.type}</TableCell>}
                      <TableCell className={`text-right tabular-nums ${m.delta < 0 ? 'text-destructive' : ''}`}>{signed(m.delta, m.uom)}</TableCell>
                      <TableCell className="max-w-72 whitespace-normal text-muted-foreground">{m.reason ?? '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          {(movements.data?.length ?? 0) >= MOVEMENT_LIMIT && (
            <p className="text-xs text-muted-foreground">Showing the latest {MOVEMENT_LIMIT} records only — narrow the date range to see older ones.</p>
          )}
        </QueryState>
      </div>
    </ReportSection>
  )
}
