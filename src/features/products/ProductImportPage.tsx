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
  DRAFT_STATUS_TEXT,
  IMPORT_ATTRIBUTES,
  OPENING_STOCK_NOTE,
  summarizeAnalysis,
  TAX_BASIS_NOTE,
  TEMPLATE_HEADERS,
  type ImportAnalysis,
  type ImportContext,
  type ImportRow,
  type TierPlan,
} from './catalog-import'
import { taxBasisText } from './catalog-utils'
import { parseCsv, toCsv } from './csv'
import { runImport, type ImportSummary } from './import-runner'
import { catalogKeys, useAttributes, useBrands, useBusinessSettings, useCategories, useHsnCodes, useInvalidateCatalog, useTaxRates, useUnits } from './queries'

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
  const taxRates = useTaxRates()
  const settings = useBusinessSettings()
  const items = useQuery({ queryKey: catalogKeys.items(ITEMS_FILTER), queryFn: () => api.catalog.listItems(ITEMS_FILTER) })
  const masters = [categories, brands, attributes, units, hsnCodes, taxRates, settings, items]
  const loading = masters.some((q) => q.isLoading)
  const loadError = masters.find((q) => q.error)?.error

  const context = (): ImportContext => ({
    categories: categories.data ?? [],
    brands: brands.data ?? [],
    attributes: attributes.data ?? [],
    units: units.data ?? [],
    hsnCodes: hsnCodes.data ?? [],
    taxRates: taxRates.data ?? [],
    taxBasis: settings.data,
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
  const preview = analysis ? summarizeAnalysis(analysis) : null
  const basisText = taxBasisText(settings.data)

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
                Columns: {TEMPLATE_HEADERS.join(', ')}. Rows with the same Product Code become one product with several variants.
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
                  onClick={() => downloadText('product-import-template.csv', '﻿' + toCsv([TEMPLATE_HEADERS]))}
                >
                  <Download aria-hidden /> Download template
                </Button>
              </div>
              <ul className="list-disc pl-5 text-xs text-muted-foreground">
                <li>
                  Price Status must be CONFIRMED or “{DRAFT_STATUS_TEXT}”. Draft prices are never made live — they go to Price approvals for the owner.
                </li>
                <li>
                  {canPricing
                    ? 'CONFIRMED prices become live prices.'
                    : 'You do not have the pricing permission: CONFIRMED prices are also sent to Price approvals, and Purchase Cost is ignored.'}
                </li>
                <li>
                  Existing products (Product Code) and variants (SKU) are matched, never duplicated, and their details are kept; only a CONFIRMED price
                  {canPricing ? '' : ' (with the pricing permission)'} changes a live price.
                </li>
                <li>Unknown categories and brands are errors (add them in Catalogue masters first). New attribute values (sizes, colours, …) are created.</li>
                <li>
                  GST Rate must match the name of a GST rate configured in Settings → GST, or be left blank (flagged: the product cannot be billed until it is
                  set). HSN is optional (4, 6 or 8 digits, set up under Catalogue masters → HSN codes). Never guess either — the owner/accountant confirms them.
                </li>
                <li>
                  {TAX_BASIS_NOTE}
                  {basisText ? ` Current setting: ${basisText}.` : ''}
                </li>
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
                <CardDescription>Nothing has been saved yet. Rows with errors are skipped.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3">
                {analysis.fileErrors.map((e) => (
                  <Alert key={e} variant="destructive" role="alert">
                    <AlertTriangle aria-hidden />
                    <AlertDescription>{e}</AlertDescription>
                  </Alert>
                ))}
                {preview && <PreviewSummary s={preview} />}
                {analysis.unknownColumns.length > 0 && (
                  <Alert>
                    <Info aria-hidden />
                    <AlertTitle>Ignored column(s)</AlertTitle>
                    <AlertDescription>{analysis.unknownColumns.join(', ')}</AlertDescription>
                  </Alert>
                )}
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
                  <Button onClick={() => run.mutate(analysis)} disabled={!preview || preview.ready === 0 || run.isPending}>
                    <Upload aria-hidden /> {run.isPending ? 'Importing…' : `Import ${preview?.ready ?? 0} valid row(s)`}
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

function PreviewSummary({ s }: { s: ReturnType<typeof summarizeAnalysis> }) {
  const stat = (label: string, value: number, tone: 'default' | 'bad' | 'warn' = 'default') => (
    <div className={`rounded-md border p-2 ${tone === 'bad' && value > 0 ? 'border-destructive/50' : tone === 'warn' && value > 0 ? 'border-amber-500/50' : ''}`}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-lg font-semibold tabular-nums">{value}</div>
    </div>
  )
  return (
    <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6" aria-label="Import summary">
      {stat('Rows', s.rows)}
      {stat('Ready to import', s.ready)}
      {stat('Rows with errors (skipped)', s.withErrors, 'bad')}
      {stat('Ready rows with warnings', s.withWarnings, 'warn')}
      {stat('New products', s.newProducts)}
      {stat('New variants', s.newVariants)}
      {stat('Existing variants matched', s.existingMatched)}
      {stat('Live prices set', s.livePrices)}
      {stat('Draft rows', s.draftRows, 'warn')}
      {stat('Price suggestions (not live)', s.draftSuggestions, 'warn')}
      {stat('Without GST rate', s.missingGstRate, 'warn')}
      {stat('Without HSN', s.missingHsn, 'warn')}
    </div>
  )
}

function priceText(p: TierPlan | undefined) {
  if (!p) return '—'
  const label = p.action === 'live' ? 'live' : p.action === 'suggest' ? 'DRAFT → suggestion' : 'unchanged'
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
  const showCost = rows.some((r) => r.values.purchaseCost)
  const showStock = rows.some((r) => r.values.stockLocation || r.values.warehouseOpening || r.values.retailOpening)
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
            <TableHead>GST / HSN</TableHead>
            {showCost && <TableHead className="text-right">Cost</TableHead>}
            {showStock && <TableHead>Stock (info only — not created)</TableHead>}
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
                  {v.variantLabel && <div className="text-xs text-muted-foreground">{v.variantLabel}</div>}
                </TableCell>
                <TableCell className="font-mono text-xs">{v.sku || '—'}</TableCell>
                <TableCell className="text-sm">
                  {v.category || '—'}
                  {v.brand && <div className="text-xs text-muted-foreground">{v.brand}</div>}
                </TableCell>
                <TableCell className="max-w-40 text-xs whitespace-normal">{attrs.length ? attrs.join(' · ') : '—'}</TableCell>
                <TableCell className="text-right tabular-nums">{priceText(r.prices.find((p) => p.tier === 'retail'))}</TableCell>
                <TableCell className="text-right tabular-nums">{priceText(r.prices.find((p) => p.tier === 'wholesale'))}</TableCell>
                <TableCell className="text-xs whitespace-normal">
                  <div className={r.missingGstRate ? 'text-amber-700 dark:text-amber-400' : undefined}>{v.gstRate || (r.missingGstRate ? 'GST rate not set' : r.existingProductId ? 'existing rate kept' : 'HSN default rate')}</div>
                  <div className={r.missingHsn ? 'text-muted-foreground' : undefined}>{v.hsn ? `HSN ${v.hsn}` : 'HSN not set'}</div>
                </TableCell>
                {showCost && (
                  <TableCell className="text-right tabular-nums">
                    {r.purchaseCost !== null ? formatCurrency(r.purchaseCost) : v.purchaseCost ? <span className="text-xs text-muted-foreground">ignored</span> : '—'}
                  </TableCell>
                )}
                {showStock && (
                  <TableCell className="text-xs text-muted-foreground">
                    {v.stockLocation && <div>{v.stockLocation}</div>}
                    {v.warehouseOpening && <div className="tabular-nums">WH qty {v.warehouseOpening} (not posted)</div>}
                    {v.retailOpening && <div className="tabular-nums">Retail qty {v.retailOpening} (not posted)</div>}
                    {!v.stockLocation && !v.warehouseOpening && !v.retailOpening && '—'}
                  </TableCell>
                )}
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
        {s.attributesCreated.length > 0 && <p className="text-sm">Attribute values created: {s.attributesCreated.join(', ')}</p>}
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
