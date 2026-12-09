import { useMemo, useState } from 'react'

import { EmptyState, QueryState } from '@/components/common/QueryState'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth } from '@/features/auth/use-auth'
import { formatStock } from '@/lib/format'

import { csvMeters, csvPieces, typeLabel } from './csv'
import { useInTransit, useInventoryPosition, useLowStock } from './queries'
import { groupStock, stockSummary, type StockDimension } from './report-logic'
import { CsvButton, LocationTypeBadge, MetersCell, NumHead, PiecesCell, ReportSection, SplitStat } from './report-ui'

function ScopeNote() {
  const { can } = useAuth()
  return can('inventory.all_locations') ? (
    <>All locations.</>
  ) : (
    <>Only the locations you have access to are included.</>
  )
}

export function StockSummaryReport() {
  const { can } = useAuth()
  const allLocations = can('inventory.all_locations')
  const position = useInventoryPosition()
  const inTransit = useInTransit()
  const summary = useMemo(() => stockSummary(position.data ?? [], inTransit.data ?? []), [position.data, inTransit.data])

  return (
    <QueryState isLoading={position.isLoading || inTransit.isLoading} error={position.error ?? inTransit.error} onRetry={() => void position.refetch()}>
      <div className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <SplitStat
            title={allLocations ? 'Total business stock' : 'Total stock at your locations'}
            value={summary.total}
            hint="Warehouse + retail (meters and pieces shown separately)"
          />
          <SplitStat title="Warehouse stock (wholesale)" value={summary.warehouse} />
          <SplitStat title="Retail shop stock" value={summary.retail} />
          <SplitStat title="In transit" value={summary.inTransit} hint={`${summary.inTransitTransfers} dispatched transfer(s) not yet received`} />
        </div>
        <ReportSection
          title="Stock by location"
          description={<ScopeNote />}
          actions={
            <CsvButton
              name="stock-by-location"
              headers={['Location', 'Type', 'Meters', 'Pieces']}
              rows={() => summary.locations.map((l) => [l.name, typeLabel(l.type), csvMeters(l.stock.meters), csvPieces(l.stock.pieces)])}
              disabled={summary.locations.length === 0}
            />
          }
        >
          {summary.locations.length === 0 ? (
            <EmptyState title="No stock recorded" description="Receive rolls or pieces to see stock here." />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Location</TableHead>
                  <TableHead>Type</TableHead>
                  <NumHead>Meters</NumHead>
                  <NumHead>Pieces</NumHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {summary.locations.map((l) => (
                  <TableRow key={l.warehouseId}>
                    <TableCell>{l.name}</TableCell>
                    <TableCell>
                      <LocationTypeBadge type={l.type} />
                    </TableCell>
                    <MetersCell value={l.stock.meters} />
                    <PiecesCell value={l.stock.pieces} />
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </ReportSection>
      </div>
    </QueryState>
  )
}

const DIMENSION_LABEL: Record<StockDimension, string> = { product: 'Product', brand: 'Brand', category: 'Category', size: 'Size' }

export function GroupedStockReport({ dimension }: { dimension: StockDimension }) {
  const position = useInventoryPosition()
  const [search, setSearch] = useState('')
  const groups = useMemo(() => groupStock(position.data ?? [], dimension), [position.data, dimension])
  const term = search.trim().toLowerCase()
  const list = term ? groups.filter((g) => g.label.toLowerCase().includes(term) || g.detail?.toLowerCase().includes(term)) : groups
  const label = DIMENSION_LABEL[dimension]

  return (
    <ReportSection
      title={`Stock by ${label.toLowerCase()}`}
      description={
        <>
          Retail shop vs warehouse stock. Meters and pieces are never added together. <ScopeNote />
        </>
      }
      actions={
        <>
          <Input className="w-56" placeholder={`Filter ${label.toLowerCase()}`} aria-label={`Filter ${label.toLowerCase()}`} value={search} onChange={(e) => setSearch(e.target.value)} />
          <CsvButton
            name={`stock-by-${dimension}`}
            headers={[label, ...(dimension === 'product' ? ['Brand / category'] : []), 'Retail meters', 'Retail pieces', 'Warehouse meters', 'Warehouse pieces', 'Total meters', 'Total pieces']}
            rows={() =>
              list.map((g) => [
                g.label,
                ...(dimension === 'product' ? [g.detail ?? ''] : []),
                csvMeters(g.retail.meters),
                csvPieces(g.retail.pieces),
                csvMeters(g.warehouse.meters),
                csvPieces(g.warehouse.pieces),
                csvMeters(g.total.meters),
                csvPieces(g.total.pieces),
              ])
            }
            disabled={list.length === 0}
          />
        </>
      }
    >
      <QueryState isLoading={position.isLoading} error={position.error} onRetry={() => void position.refetch()}>
        {list.length === 0 ? (
          <EmptyState title="No stock" description={term ? 'Nothing matches the filter.' : 'No stock is recorded at the locations you can see.'} />
        ) : (
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead rowSpan={2}>{label}</TableHead>
                  <TableHead colSpan={2} className="text-center">Retail shop</TableHead>
                  <TableHead colSpan={2} className="text-center">Warehouse</TableHead>
                  <TableHead colSpan={2} className="text-center">Total</TableHead>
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
                {list.map((g) => (
                  <TableRow key={g.key}>
                    <TableCell>
                      <div className="font-medium">{g.label}</div>
                      {g.detail && <div className="text-xs text-muted-foreground">{g.detail}</div>}
                    </TableCell>
                    <MetersCell value={g.retail.meters} />
                    <PiecesCell value={g.retail.pieces} />
                    <MetersCell value={g.warehouse.meters} />
                    <PiecesCell value={g.warehouse.pieces} />
                    <MetersCell value={g.total.meters} />
                    <PiecesCell value={g.total.pieces} />
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </QueryState>
    </ReportSection>
  )
}

export function LowStockReport() {
  const low = useLowStock()
  const rows = low.data ?? []
  return (
    <ReportSection
      title="Low stock"
      description={
        <>
          Items below their reorder level at a location. <ScopeNote />
        </>
      }
      actions={
        <CsvButton
          name="low-stock"
          headers={['Location', 'Type', 'SKU', 'Product', 'Brand', 'Category', 'Size', 'Unit', 'Reorder level', 'In stock', 'Shortfall']}
          rows={() =>
            rows.map((r) => {
              const fmt = r.uom === 'meter' ? csvMeters : csvPieces
              return [r.locationName, typeLabel(r.locationType), r.sku, r.productName, r.brandName, r.categoryName, r.size, r.uom, fmt(r.minQuantity), fmt(r.quantity), fmt(r.minQuantity - r.quantity)]
            })
          }
          disabled={rows.length === 0}
        />
      }
    >
      <QueryState isLoading={low.isLoading} error={low.error} onRetry={() => void low.refetch()}>
        {rows.length === 0 ? (
          <EmptyState title="Nothing is below its reorder level" description="Reorder levels are set per product and location in Inventory." />
        ) : (
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Location</TableHead>
                  <TableHead>Product</TableHead>
                  <TableHead>Brand / category / size</TableHead>
                  <NumHead>Reorder level</NumHead>
                  <NumHead>In stock</NumHead>
                  <NumHead>Shortfall</NumHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={`${r.variantId}:${r.warehouseId}`}>
                    <TableCell>
                      <div>{r.locationName}</div>
                      <LocationTypeBadge type={r.locationType} />
                    </TableCell>
                    <TableCell>
                      <div className="font-medium">{r.productName}</div>
                      <div className="font-mono text-xs text-muted-foreground">{r.sku}</div>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{[r.brandName, r.categoryName, r.size].filter(Boolean).join(' · ')}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatStock(r.minQuantity, r.uom)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatStock(r.quantity, r.uom)}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums text-destructive">{formatStock(r.minQuantity - r.quantity, r.uom)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </QueryState>
    </ReportSection>
  )
}
