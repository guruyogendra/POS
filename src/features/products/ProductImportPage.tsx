import { useMutation, useQuery } from '@tanstack/react-query'
import { AlertTriangle, ArrowLeft, Download, FileUp, Info, Upload } from 'lucide-react'
import { useState, type ChangeEvent } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'

import { PageHeader } from '@/components/common/PageHeader'
import { QueryState } from '@/components/common/QueryState'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useApi } from '@/data/api-context'
import { errorMessage } from '@/data/errors'
import { useAuth } from '@/features/auth/use-auth'
import { useOrganizationId } from '@/hooks/use-organization-id'
import { formatCurrency } from '@/lib/format'

import { downloadText } from './catalog-export'
import {
  analyzeImport,
  buildImportPlan,
  IMPORT_ATTRIBUTES,
  IMPORT_COLUMNS,
  OPENING_STOCK_NOTE,
  type ImportAnalysis,
  type ImportContext,
  type ImportRow,
  type TierPlan,
} from './catalog-import'
import { parseCsv, toCsv } from './csv'
import { runImport, type ImportSummary } from './import-runner'
import { catalogKeys, useAttributes, useBrands, useCategories, useHsnCodes, useInvalidateCatalog, useUnits } from './queries'

const ITEMS_FILTER = { includeInactive: true, limit: 10000 }
const MAX_FILE_BYTES = 5 * 1024 * 1024

export function ProductImportPage() {
  const api = useApi()
  const { can } = useAuth()
  const organizationId = useOrganizationId()
  const invalidate = useInvalidateCatalog()
  const canPricing = can('pricing.manage')
  const [fileName, setFileName] = useState<string | null>(null)
  const [analysis, setAnalysis] = useState<ImportAnalysis | null>(null)
  const [summary, setSummary] = useState<ImportSummary | null>(null)

  const categories = useCategories()
  const brands = useBrands()
  const attributes = useAttributes()
  const units = useUnits()
  const hsnCodes = useHsnCodes()
  const items = useQuery({ queryKey: catalogKeys.items(ITEMS_FILTER), queryFn: () => api.catalog.listItems(ITEMS_FILTER) })
  const masters = [categories, brands, attributes, units, hsnCodes, items]
  const loading = masters.some((q) => q.isLoading)
  const loadError = masters.find((q) => q.error)?.error

  const context = (): ImportContext => ({
    categories: categories.data ?? [],
    brands: brands.data ?? [],
    attributes: attributes.data ?? [],
    units: units.data ?? [],
    hsnCodes: hsnCodes.data ?? [],
    existingVariants: items.data ?? [],
    canManageCatalog: can('catalog.manage'),
    canManagePricing: canPricing,
  })

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    setSummary(null)
    if (!file) return
    if (file.size > MAX_FILE_BYTES) {
      toast.error('The file is larger than 5 MB. Split it into smaller files.')
      return
    }
    try {
      const text = await file.text()
      setFileName(file.name)
      setAnalysis(analyzeImport(parseCsv(text), context()))
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      e.target.value = ''
    }
  }

  const run = useMutation({
    mutationFn: async (a: ImportAnalysis) => {
      const ctx = context()
      const plan = buildImportPlan(a, ctx)
      return runImport(api, plan, { organizationId, brands: ctx.brands, units: ctx.units, hsnCodes: ctx.hsnCodes, canViewCosts: can('costs.view') })
    },
    onSuccess: async (s) => {
      setSummary(s)
      setAnalysis(null)
      await invalidate()
      if (s.failures.length) toast.error(`${s.failures.length} product(s) could not be imported — see the summary`)
      else toast.success('Import finished')
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const rows = analysis?.rows ?? []
  const validRows = rows.filter((r) => r.errors.length === 0)
  const errorRows = rows.length - validRows.length
  const newProducts = new Set(validRows.filter((r) => !r.existingProductId).map((r) => r.values.productCode.toLowerCase())).size
  const suggestionCount = validRows.reduce((n, r) => n + r.prices.filter((p) => p.action === 'suggest').length, 0)
  const liveCount = validRows.reduce((n, r) => n + r.prices.filter((p) => p.action === 'live').length, 0)

  return (
    <>
      <PageHeader
        title="Import products from CSV"
        description="Add products and variants in bulk. Nothing is saved until you confirm the preview."
        actions={
          <Button asChild variant="outline">
            <Link to="/products">
              <ArrowLeft aria-hidden /> Products
            </Link>
          </Button>
        }
      />

      <QueryState isLoading={loading} error={loadError}>
        <div className="grid gap-4">
          <Card>
            <CardHeader>
              <CardTitle>1. Choose a CSV file</CardTitle>
              <CardDescription>
                Columns: {IMPORT_COLUMNS.map((c) => c.header).join(', ')}. Rows with the same Product Code become one product with several variants.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <Label htmlFor="import-file" className="sr-only">
                  CSV file
                </Label>
                <input
                  id="import-file"
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(e) => void onFile(e)}
                  className="block text-sm file:mr-3 file:rounded-md file:border file:bg-background file:px-3 file:py-1.5 file:text-sm"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => downloadText('product-import-template.csv', '﻿' + toCsv([IMPORT_COLUMNS.map((c) => c.header)]))}
                >
                  <Download aria-hidden /> Download template
                </Button>
              </div>
              <ul className="list-disc pl-5 text-xs text-muted-foreground">
                <li>Price Status must be CONFIRMED or NEEDS_OWNER_CONFIRMATION. NEEDS_OWNER_CONFIRMATION prices are never made live — they go to Price approvals.</li>
                <li>
                  {canPricing
                    ? 'CONFIRMED prices become live prices.'
                    : 'You do not have the pricing permission: CONFIRMED prices are also sent to Price approvals, and Purchase Cost is ignored.'}
                </li>
                <li>Existing SKUs are matched and kept as they are; only a CONFIRMED price{canPricing ? '' : ' (with the pricing permission)'} changes their live price.</li>
                <li>Unknown brands and attribute values (sizes, colours, …) are created; unknown categories are errors.</li>
              </ul>
              <Alert>
                <Info aria-hidden />
                <AlertTitle>Opening stock is not imported</AlertTitle>
                <AlertDescription>{OPENING_STOCK_NOTE}</AlertDescription>
              </Alert>
            </CardContent>
          </Card>

          {analysis && (
            <Card>
              <CardHeader>
                <CardTitle>2. Preview{fileName ? ` — ${fileName}` : ''}</CardTitle>
                <CardDescription>
                  {rows.length} row(s): {validRows.length} ready, {errorRows} with errors (skipped). {newProducts} new product(s), {liveCount} live price(s),{' '}
                  {suggestionCount} price suggestion(s).
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3">
                {analysis.fileErrors.map((e) => (
                  <Alert key={e} variant="destructive" role="alert">
                    <AlertTriangle aria-hidden />
                    <AlertDescription>{e}</AlertDescription>
                  </Alert>
                ))}
                {analysis.hasOpeningQuantities && (
                  <Alert className="border-amber-500/50">
                    <AlertTriangle aria-hidden />
                    <AlertTitle>Opening quantities in the file will NOT be posted</AlertTitle>
                    <AlertDescription>{OPENING_STOCK_NOTE}</AlertDescription>
                  </Alert>
                )}
                {rows.length > 0 && <PreviewTable rows={rows} />}
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <Button variant="outline" onClick={() => setAnalysis(null)} disabled={run.isPending}>
                    Cancel
                  </Button>
                  <Button onClick={() => run.mutate(analysis)} disabled={validRows.length === 0 || run.isPending}>
                    <Upload aria-hidden /> {run.isPending ? 'Importing…' : `Import ${validRows.length} valid row(s)`}
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {summary && <SummaryCard summary={summary} />}
        </div>
      </QueryState>
    </>
  )
}

function priceText(p: TierPlan | undefined) {
  if (!p) return '—'
  const label = p.action === 'live' ? 'live' : p.action === 'suggest' ? 'suggestion' : 'unchanged'
  return (
    <>
      <div>{formatCurrency(p.price)}</div>
      <div className={`text-xs ${p.action === 'suggest' ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground'}`}>{label}</div>
    </>
  )
}

function rowStatus(r: ImportRow) {
  if (r.errors.length) return <Badge variant="destructive">Error</Badge>
  if (r.existingVariantId) return <Badge variant="secondary">Update existing variant</Badge>
  if (r.existingProductId) return <Badge variant="outline">New variant</Badge>
  return <Badge>New</Badge>
}

function PreviewTable({ rows }: { rows: ImportRow[] }) {
  return (
    <div className="max-h-[60vh] overflow-auto rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Line</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Product</TableHead>
            <TableHead>SKU</TableHead>
            <TableHead>Category / brand</TableHead>
            <TableHead>Attributes</TableHead>
            <TableHead className="text-right">Retail</TableHead>
            <TableHead className="text-right">Wholesale</TableHead>
            <TableHead className="text-right">Cost</TableHead>
            <TableHead className="text-right">Opening qty (not posted)</TableHead>
            <TableHead>Messages</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => {
            const v = r.values
            const attrs = IMPORT_ATTRIBUTES.map((a) => v[a.key]).filter(Boolean)
            return (
              <TableRow key={r.line} className={r.errors.length ? 'bg-destructive/5' : undefined}>
                <TableCell className="tabular-nums">{r.line}</TableCell>
                <TableCell>{rowStatus(r)}</TableCell>
                <TableCell className="max-w-48 whitespace-normal">
                  <div className="font-medium">{v.productName || '—'}</div>
                  <div className="text-xs text-muted-foreground">{v.productCode}</div>
                </TableCell>
                <TableCell className="font-mono text-xs">{v.sku || '—'}</TableCell>
                <TableCell className="text-sm">
                  {v.category || '—'}
                  {v.brand && <div className="text-xs text-muted-foreground">{v.brand}</div>}
                </TableCell>
                <TableCell className="max-w-40 text-xs whitespace-normal">{attrs.length ? attrs.join(' · ') : '—'}</TableCell>
                <TableCell className="text-right tabular-nums">{priceText(r.prices.find((p) => p.tier === 'retail'))}</TableCell>
                <TableCell className="text-right tabular-nums">{priceText(r.prices.find((p) => p.tier === 'wholesale'))}</TableCell>
                <TableCell className="text-right tabular-nums">{r.purchaseCost !== null ? formatCurrency(r.purchaseCost) : v.purchaseCost ? <span className="text-xs text-muted-foreground">ignored</span> : '—'}</TableCell>
                <TableCell className="text-right text-xs text-muted-foreground tabular-nums">
                  {v.warehouseOpening || v.retailOpening ? (
                    <>
                      <div>WH {v.warehouseOpening || '—'}</div>
                      <div>Retail {v.retailOpening || '—'}</div>
                    </>
                  ) : (
                    '—'
                  )}
                </TableCell>
                <TableCell className="max-w-80 text-xs whitespace-normal">
                  <ul className="grid gap-0.5">
                    {r.errors.map((m) => (
                      <li key={m} className="text-destructive">
                        {m}
                      </li>
                    ))}
                    {r.warnings.map((m) => (
                      <li key={m} className="text-amber-700 dark:text-amber-400">
                        {m}
                      </li>
                    ))}
                    {r.info.map((m) => (
                      <li key={m} className="text-muted-foreground">
                        {m}
                      </li>
                    ))}
                  </ul>
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}

function SummaryCard({ summary: s }: { summary: ImportSummary }) {
  const stat = (label: string, value: number) => (
    <div className="rounded-md border p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-xl font-semibold tabular-nums">{value}</div>
    </div>
  )
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FileUp className="size-5" aria-hidden /> Import result
        </CardTitle>
        <CardDescription>{OPENING_STOCK_NOTE}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="grid gap-2 sm:grid-cols-4">
          {stat('Products created', s.productsCreated)}
          {stat('Products updated', s.productsUpdated)}
          {stat('Variants created', s.variantsCreated)}
          {stat('Variants updated', s.variantsUpdated)}
          {stat('Variants unchanged', s.variantsUnchanged)}
          {stat('Live prices set', s.livePricesSet)}
          {stat('Price suggestions created', s.suggestionsCreated)}
          {stat('Rows skipped', s.skipped.length)}
        </div>
        {s.suggestionsCreated > 0 && (
          <Alert className="border-amber-500/50">
            <AlertTriangle aria-hidden />
            <AlertTitle>{s.suggestionsCreated} suggested price(s) are NOT live yet</AlertTitle>
            <AlertDescription>
              <span>
                The owner must review them in{' '}
                <Link to="/products/price-approvals" className="underline">
                  Price approvals
                </Link>
                .
              </span>
            </AlertDescription>
          </Alert>
        )}
        {(s.brandsCreated.length > 0 || s.attributesCreated.length > 0) && (
          <p className="text-sm">
            Created: {[...s.brandsCreated.map((b) => `brand ${b}`), ...s.attributesCreated].join(', ')}
          </p>
        )}
        {s.failures.length > 0 && (
          <div className="grid gap-1">
            <p className="text-sm font-medium text-destructive">Failed products</p>
            <ul className="list-disc pl-5 text-sm">
              {s.failures.map((f) => (
                <li key={f.productCode}>
                  {f.productCode} (line {f.lines.join(', ')}): {f.message}
                </li>
              ))}
            </ul>
          </div>
        )}
        {s.skipped.length > 0 && (
          <div className="grid gap-1">
            <p className="text-sm font-medium">Skipped rows</p>
            <ul className="list-disc pl-5 text-sm text-muted-foreground">
              {s.skipped.map((r) => (
                <li key={r.line}>
                  Line {r.line}: {r.reason}
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
