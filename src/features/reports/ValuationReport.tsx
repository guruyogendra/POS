import { AlertTriangle } from 'lucide-react'
import { useMemo, useState } from 'react'

import { NativeSelect } from '@/components/common/NativeSelect'
import { EmptyState, QueryState } from '@/components/common/QueryState'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatCurrency, formatStock } from '@/lib/format'

import { csvMeters, csvPieces, typeLabel } from './csv'
import { useInventoryPosition } from './queries'
import { valuation, type ValuationDimension } from './report-logic'
import { CsvButton, LocationTypeBadge, MetersCell, NumHead, PiecesCell, QtySplitText, ReportSection } from './report-ui'

const DIM_LABEL: Record<ValuationDimension, string> = { location: 'Location', category: 'Category', brand: 'Brand' }
const isDimension = (v: string): v is ValuationDimension => v in DIM_LABEL

/** Shown only with costs.view (the database also hides costs from everyone else). */
export function ValuationReport() {
  const position = useInventoryPosition()
  const [dim, setDim] = useState<ValuationDimension>('location')
  const result = useMemo(() => valuation(position.data ?? [], dim), [position.data, dim])
  const label = DIM_LABEL[dim]
  const noCosts = result.costedLines === 0 && result.uncostedLines > 0

  return (
    <QueryState isLoading={position.isLoading} error={position.error} onRetry={() => void position.refetch()}>
      <div className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Inventory value (items with a cost)</CardDescription>
            </CardHeader>
            <CardContent className="text-2xl font-semibold tabular-nums">{formatCurrency(result.totalValue)}</CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Stock lines valued</CardDescription>
            </CardHeader>
            <CardContent className="text-2xl font-semibold tabular-nums">{result.costedLines}</CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Stock lines with cost not set (not valued)</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-semibold tabular-nums">{result.uncostedLines}</div>
              <div className="text-sm text-muted-foreground">
                <QtySplitText value={result.uncostedQuantity} />
              </div>
            </CardContent>
          </Card>
        </div>

        {result.uncostedLines > 0 && (
          <Alert>
            <AlertTriangle aria-hidden />
            <AlertTitle>{noCosts ? 'Purchase costs are not set' : 'Some items have no purchase cost'}</AlertTitle>
            <AlertDescription>
              {noCosts
                ? 'No stock line has a current purchase cost, so inventory value cannot be calculated yet. '
                : `${result.uncostedLines} stock line(s) are excluded from the value above. `}
              Values are quantity × current purchase cost; missing costs are never estimated. Set costs on the product (or when receiving stock).
            </AlertDescription>
          </Alert>
        )}

        <ReportSection
          title={`Valuation by ${label.toLowerCase()}`}
          description="Quantity × current purchase cost. Quantities without a cost are listed separately."
          actions={
            <>
              <NativeSelect className="w-40" aria-label="Valuation grouping" value={dim} onChange={(e) => isDimension(e.target.value) && setDim(e.target.value)}>
                <option value="location">By location</option>
                <option value="category">By category</option>
                <option value="brand">By brand</option>
              </NativeSelect>
              <CsvButton
                name={`valuation-by-${dim}`}
                headers={[label, 'Value (INR)', 'Valued meters', 'Valued pieces', 'Lines without cost', 'Meters without cost', 'Pieces without cost']}
                rows={() =>
                  result.groups.map((g) => [
                    g.label,
                    g.value.toFixed(2),
                    csvMeters(g.costedQuantity.meters),
                    csvPieces(g.costedQuantity.pieces),
                    g.uncostedLines,
                    csvMeters(g.uncostedQuantity.meters),
                    csvPieces(g.uncostedQuantity.pieces),
                  ])
                }
                disabled={result.groups.length === 0}
              />
            </>
          }
        >
          {result.groups.length === 0 ? (
            <EmptyState title="No stock to value" />
          ) : (
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead rowSpan={2}>{label}</TableHead>
                    <TableHead rowSpan={2} className="text-right">Value</TableHead>
                    <TableHead colSpan={2} className="text-center">Valued quantity</TableHead>
                    <TableHead colSpan={3} className="text-center">Cost not set</TableHead>
                  </TableRow>
                  <TableRow>
                    <NumHead>Meters</NumHead>
                    <NumHead>Pieces</NumHead>
                    <NumHead>Lines</NumHead>
                    <NumHead>Meters</NumHead>
                    <NumHead>Pieces</NumHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.groups.map((g) => (
                    <TableRow key={g.key}>
                      <TableCell className="font-medium">{g.label}</TableCell>
                      <TableCell className="text-right tabular-nums">{g.costedQuantity.meters === 0 && g.costedQuantity.pieces === 0 ? '—' : formatCurrency(g.value)}</TableCell>
                      <MetersCell value={g.costedQuantity.meters} />
                      <PiecesCell value={g.costedQuantity.pieces} />
                      <TableCell className="text-right tabular-nums">{g.uncostedLines || '—'}</TableCell>
                      <MetersCell value={g.uncostedQuantity.meters} />
                      <PiecesCell value={g.uncostedQuantity.pieces} />
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </ReportSection>

        {result.uncosted.length > 0 && (
          <ReportSection
            title="Items with cost not set"
            description="These stock lines are not included in the inventory value."
            actions={
              <CsvButton
                name="cost-not-set"
                headers={['Location', 'Type', 'SKU', 'Product', 'Brand', 'Category', 'Unit', 'Quantity']}
                rows={() =>
                  result.uncosted.map((r) => [r.locationName, typeLabel(r.locationType), r.sku, r.productName, r.brandName, r.categoryName, r.uom, r.uom === 'meter' ? csvMeters(r.quantity) : csvPieces(r.quantity)])
                }
              />
            }
          >
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Product</TableHead>
                    <TableHead>Location</TableHead>
                    <NumHead>Quantity</NumHead>
                    <TableHead>Cost</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.uncosted.map((r) => (
                    <TableRow key={`${r.variantId}:${r.warehouseId}`}>
                      <TableCell>
                        <div className="font-medium">{r.productName}</div>
                        <div className="font-mono text-xs text-muted-foreground">{r.sku}</div>
                      </TableCell>
                      <TableCell>
                        <span className="inline-flex items-center gap-1">
                          {r.locationName} <LocationTypeBadge type={r.locationType} />
                        </span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{formatStock(r.quantity, r.uom)}</TableCell>
                      <TableCell>
                        <Badge variant="destructive">Cost not set</Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </ReportSection>
        )}
      </div>
    </QueryState>
  )
}
