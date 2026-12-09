import { useQuery } from '@tanstack/react-query'
import { BadgeCheck, Download, Plus, Search, Settings2, Upload } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'

import { NativeSelect } from '@/components/common/NativeSelect'
import { PageHeader } from '@/components/common/PageHeader'
import { EmptyState, QueryState } from '@/components/common/QueryState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useApi } from '@/data/api-context'
import type { CatalogFilters, UomKind } from '@/data/models'
import { useAuth } from '@/features/auth/use-auth'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { formatCurrency, formatStock } from '@/lib/format'

import { catalogToCsv, downloadText } from './catalog-export'
import { categoryLabel, otherAttributeSummary, scopedAttributeValues, taxBasisSentence, taxBasisShort, UOM_LABELS } from './catalog-utils'
import { GstStatus, StatusBadge, TaxBasisNote } from './components'
import { catalogKeys, useAttributes, useAttributeScopes, useBrands, useBusinessSettings, useCategories, useLowStock, useMyLocations } from './queries'

const LIMIT = 500

export function ProductListPage() {
  const api = useApi()
  const { can } = useAuth()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [brandId, setBrandId] = useState('')
  const [size, setSize] = useState('')
  const [uom, setUom] = useState<'' | UomKind>('')
  const [includeInactive, setIncludeInactive] = useState(false)
  const [lowStockOnly, setLowStockOnly] = useState(false)
  const debouncedSearch = useDebouncedValue(search.trim(), 300)
  const canSeeStockAlerts = can('inventory.view')

  const categories = useCategories()
  const brands = useBrands()
  const attributes = useAttributes()
  const scopes = useAttributeScopes()
  const locations = useMyLocations()
  const lowStock = useLowStock(canSeeStockAlerts)
  const settings = useBusinessSettings()
  const retailBasis = taxBasisShort('retail', settings.data)
  const wholesaleBasis = taxBasisShort('wholesale', settings.data)
  const filters: CatalogFilters = {
    search: debouncedSearch || undefined,
    categoryId: categoryId || undefined,
    brandId: brandId || undefined,
    size: size || undefined,
    uom: uom || undefined,
    includeInactive,
    limit: LIMIT,
  }
  const items = useQuery({
    queryKey: catalogKeys.items(filters),
    queryFn: () => api.catalog.listItems(filters),
  })
  // Low-stock alerts are optional: without access (or on error) nothing special is shown.
  const lowIds = new Set((lowStock.data ?? []).map((r) => r.variantId))
  const allRows = items.data ?? []
  const rows = lowStockOnly ? allRows.filter((r) => lowIds.has(r.variantId)) : allRows
  const productCount = new Set(rows.map((r) => r.productId)).size
  const hasFilters = Boolean(debouncedSearch || categoryId || brandId || size || uom || lowStockOnly)

  // Stock columns follow the locations this user can see (RLS): a cashier sees retail stock only.
  const myTypes = new Set((locations.data ?? []).map((l) => l.locationType))
  const showRetail = myTypes.has('retail')
  const showWarehouse = myTypes.has('warehouse')
  const showCombined = !showRetail && !showWarehouse

  const allCategories = categories.data ?? []
  const allBrands = brands.data ?? []
  const sizeValues = [...new Set(scopedAttributeValues(attributes.data ?? [], categoryId ? (scopes.data ?? []) : [], 'size', categoryId).map((a) => a.value))]

  const exportCsv = () => {
    if (rows.length === 0) return
    downloadText(`catalogue-${new Date().toISOString().slice(0, 10)}.csv`, catalogToCsv(rows))
    toast.success(`Exported ${rows.length} variant(s)`)
  }

  return (
    <>
      <PageHeader
        title="Products"
        description="Textile catalogue: brands, sizes, variants, prices and stock by channel."
        actions={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button asChild variant="outline">
              <Link to="/products/masters">
                <Settings2 aria-hidden /> Catalogue masters
              </Link>
            </Button>
            {(can('pricing.manage') || can('catalog.manage')) && (
              <Button asChild variant="outline">
                <Link to="/products/price-approvals">
                  <BadgeCheck aria-hidden /> Price approvals
                </Link>
              </Button>
            )}
            <Button variant="outline" onClick={exportCsv} disabled={rows.length === 0}>
              <Download aria-hidden /> Export CSV
            </Button>
            {can('catalog.manage') && (
              <Button asChild variant="outline">
                <Link to="/products/import">
                  <Upload aria-hidden /> Import CSV
                </Link>
              </Button>
            )}
            {can('catalog.manage') && (
              <Button asChild>
                <Link to="/products/new">
                  <Plus aria-hidden /> Add product
                </Link>
              </Button>
            )}
          </div>
        }
      />

      <Card className="mb-4">
        <CardContent className="grid gap-4 md:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))] lg:items-end">
          <div className="grid gap-1.5">
            <Label htmlFor="product-search">Search</Label>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                id="product-search"
                type="search"
                className="pl-8"
                placeholder="Name, SKU, code, barcode, colour or design"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="filter-category">Category</Label>
            <NativeSelect
              id="filter-category"
              value={categoryId}
              onChange={(e) => {
                setCategoryId(e.target.value)
                setSize('')
              }}
            >
              <option value="">All categories</option>
              {allCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {categoryLabel(c, allCategories) + (c.isActive ? '' : ' (inactive)')}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="filter-brand">Brand</Label>
            <NativeSelect id="filter-brand" value={brandId} onChange={(e) => setBrandId(e.target.value)}>
              <option value="">All brands</option>
              {allBrands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name + (b.isActive ? '' : ' (inactive)')}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="filter-size">Size</Label>
            <NativeSelect id="filter-size" value={size} onChange={(e) => setSize(e.target.value)}>
              <option value="">All sizes</option>
              {sizeValues.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="filter-unit">Unit</Label>
            <NativeSelect id="filter-unit" value={uom} onChange={(e) => setUom(e.target.value === 'meter' || e.target.value === 'piece' ? e.target.value : '')}>
              <option value="">All units</option>
              <option value="meter">Meter (fabric by length)</option>
              <option value="piece">Piece</option>
            </NativeSelect>
          </div>
          <div className="flex flex-wrap items-center gap-6 md:col-span-2 lg:col-span-5">
            <div className="flex h-8 items-center gap-2">
              <Switch id="include-inactive" checked={includeInactive} onCheckedChange={setIncludeInactive} />
              <Label htmlFor="include-inactive">Include inactive</Label>
            </div>
            {canSeeStockAlerts && (
              <div className="flex h-8 items-center gap-2">
                <Switch id="low-stock-only" checked={lowStockOnly} onCheckedChange={setLowStockOnly} disabled={lowStock.isError} />
                <Label htmlFor="low-stock-only">Low stock only{lowStock.data ? ` (${lowIds.size})` : ''}</Label>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <QueryState isLoading={items.isLoading} error={items.error} onRetry={() => void items.refetch()}>
        {rows.length === 0 ? (
          <EmptyState
            title={hasFilters ? 'No matching products' : 'No products yet'}
            description={
              hasFilters
                ? 'Try a different search or clear the filters.'
                : 'Add your first fabric or garment. Set up categories, brands and attributes in Catalogue masters first.'
            }
            action={
              !hasFilters && can('catalog.manage') ? (
                <Button asChild size="sm" className="mt-2">
                  <Link to="/products/new">Add product</Link>
                </Button>
              ) : undefined
            }
          />
        ) : (
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead>SKU</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Brand</TableHead>
                  <TableHead>Size</TableHead>
                  <TableHead>Colour</TableHead>
                  <TableHead>Design</TableHead>
                  <TableHead>Fabric</TableHead>
                  <TableHead>Other</TableHead>
                  <TableHead className="text-right">
                    Retail <TaxBasisNote basis={retailBasis} />
                  </TableHead>
                  <TableHead className="text-right">
                    Wholesale <TaxBasisNote basis={wholesaleBasis} />
                  </TableHead>
                  <TableHead>GST / HSN</TableHead>
                  {showRetail && <TableHead className="text-right">Retail stock</TableHead>}
                  {showWarehouse && <TableHead className="text-right">Warehouse stock</TableHead>}
                  {showCombined && <TableHead className="text-right">Stock</TableHead>}
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((item, index) => {
                  const firstOfProduct = index === 0 || rows[index - 1]?.productId !== item.productId
                  return (
                    <TableRow
                      key={item.variantId}
                      className={`cursor-pointer ${firstOfProduct && index > 0 ? 'border-t-2' : ''}`}
                      onClick={() => void navigate(`/products/${item.productId}`)}
                    >
                      <TableCell className="max-w-56">
                        {firstOfProduct ? (
                          <Link to={`/products/${item.productId}`} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>
                            {item.productName}
                          </Link>
                        ) : (
                          <span className="sr-only">{item.productName}</span>
                        )}
                        {firstOfProduct && (
                          <div className="text-xs text-muted-foreground">
                            {item.productCode} · {UOM_LABELS[item.uom]}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {item.sku}
                        {item.barcode && <div className="text-muted-foreground">{item.barcode}</div>}
                      </TableCell>
                      <TableCell>{item.categoryName}</TableCell>
                      <TableCell>{item.brandName ?? '—'}</TableCell>
                      <TableCell>{item.size ?? '—'}</TableCell>
                      <TableCell>{item.colour ?? '—'}</TableCell>
                      <TableCell>{item.design ?? '—'}</TableCell>
                      <TableCell>{item.fabric ?? '—'}</TableCell>
                      <TableCell className="max-w-48 text-xs whitespace-normal">{otherAttributeSummary(item)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatCurrency(item.retailPrice)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatCurrency(item.wholesalePrice)}</TableCell>
                      <TableCell className="min-w-28">
                        {firstOfProduct ? <GstStatus ratePercent={item.gstRatePercent} hsnCode={item.hsnCode} compact /> : null}
                      </TableCell>
                      {showRetail && <TableCell className="text-right tabular-nums">{formatStock(item.retailQuantity, item.uom)}</TableCell>}
                      {showWarehouse && <TableCell className="text-right tabular-nums">{formatStock(item.warehouseQuantity, item.uom)}</TableCell>}
                      {showCombined && <TableCell className="text-right tabular-nums">{formatStock(item.stockQuantity, item.uom)}</TableCell>}
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          <StatusBadge active={item.isActive} />
                          {lowIds.has(item.variantId) && <Badge variant="destructive">Low stock</Badge>}
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </Card>
        )}
        {rows.length > 0 && (
          <p className="mt-2 text-xs text-muted-foreground">
            {productCount} product(s), {rows.length} variant(s). {taxBasisSentence(settings.data)}
            {allRows.length >= LIMIT ? ` — showing the first ${LIMIT}; refine the search to see more.` : ''}
            {showRetail && !showWarehouse && ' Stock shown for your retail location(s) only.'}
          </p>
        )}
      </QueryState>
    </>
  )
}
