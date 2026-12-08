import { useQuery } from '@tanstack/react-query'
import { Plus, Search, Settings2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'

import { PageHeader } from '@/components/common/PageHeader'
import { EmptyState, QueryState } from '@/components/common/QueryState'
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
import { formatCurrency, formatPercent, formatStock } from '@/lib/format'

import { attributeSummary, categoryLabel, UOM_LABELS } from './catalog-utils'
import { OptionSelect, StatusBadge } from './components'
import { catalogKeys, useCategories } from './queries'

const LIMIT = 500

export function ProductListPage() {
  const api = useApi()
  const { can } = useAuth()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [uom, setUom] = useState<'' | UomKind>('')
  const [includeInactive, setIncludeInactive] = useState(false)
  const debouncedSearch = useDebouncedValue(search.trim(), 300)

  const categories = useCategories()
  const filters: CatalogFilters = {
    search: debouncedSearch || undefined,
    categoryId: categoryId || undefined,
    uom: uom || undefined,
    includeInactive,
    limit: LIMIT,
  }
  const items = useQuery({ queryKey: catalogKeys.items(filters), queryFn: () => api.catalog.listItems(filters) })
  const rows = items.data ?? []
  const productCount = new Set(rows.map((r) => r.productId)).size
  const hasFilters = Boolean(debouncedSearch || categoryId || uom)

  const allCategories = categories.data ?? []
  const categoryOptions = allCategories.map((c) => ({ value: c.id, label: categoryLabel(c, allCategories) + (c.isActive ? '' : ' (inactive)') }))

  return (
    <>
      <PageHeader
        title="Products"
        description="Textile catalogue: fabrics, counts, variants and prices."
        actions={
          <>
            <Button asChild variant="outline">
              <Link to="/products/masters">
                <Settings2 aria-hidden /> Catalogue masters
              </Link>
            </Button>
            {can('catalog.manage') && (
              <Button asChild>
                <Link to="/products/new">
                  <Plus aria-hidden /> Add product
                </Link>
              </Button>
            )}
          </>
        }
      />

      <Card className="mb-4">
        <CardContent className="grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] md:items-end">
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
            <OptionSelect
              id="filter-category"
              value={categoryId}
              onChange={setCategoryId}
              options={categoryOptions}
              allowNone
              noneLabel="All categories"
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="filter-unit">Unit</Label>
            <OptionSelect
              id="filter-unit"
              value={uom}
              onChange={(v) => setUom(v === 'meter' || v === 'piece' ? v : '')}
              options={[
                { value: 'meter', label: 'Meter (fabric by length)' },
                { value: 'piece', label: 'Piece' },
              ]}
              allowNone
              noneLabel="All units"
            />
          </div>
          <div className="flex h-8 items-center gap-2">
            <Switch id="include-inactive" checked={includeInactive} onCheckedChange={setIncludeInactive} />
            <Label htmlFor="include-inactive">Include inactive</Label>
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
                : 'Add your first fabric or garment. Set up categories, counts and attributes in Catalogue masters first.'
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
                  <TableHead>Attributes</TableHead>
                  <TableHead>Unit</TableHead>
                  <TableHead>HSN</TableHead>
                  <TableHead className="text-right">GST</TableHead>
                  <TableHead className="text-right">Retail</TableHead>
                  <TableHead className="text-right">Wholesale</TableHead>
                  <TableHead className="text-right">Stock</TableHead>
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
                          <Link
                            to={`/products/${item.productId}`}
                            className="font-medium hover:underline"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {item.productName}
                          </Link>
                        ) : (
                          <span className="sr-only">{item.productName}</span>
                        )}
                        {firstOfProduct && <div className="text-xs text-muted-foreground">{item.productCode}</div>}
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {item.sku}
                        {item.barcode && <div className="text-muted-foreground">{item.barcode}</div>}
                      </TableCell>
                      <TableCell>{item.categoryName}</TableCell>
                      <TableCell className="max-w-64 whitespace-normal">{attributeSummary(item)}</TableCell>
                      <TableCell>{UOM_LABELS[item.uom]}</TableCell>
                      <TableCell>{item.hsnCode ?? '—'}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {item.gstRatePercent === null ? <span className="text-destructive">Not set</span> : formatPercent(item.gstRatePercent)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{formatCurrency(item.retailPrice)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatCurrency(item.wholesalePrice)}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatStock(item.stockQuantity, item.uom)}
                        {item.uom === 'meter' && item.rollCount > 0 && (
                          <div className="text-xs text-muted-foreground">{item.rollCount} roll(s)</div>
                        )}
                      </TableCell>
                      <TableCell>
                        <StatusBadge active={item.isActive} />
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
            {productCount} product(s), {rows.length} variant(s)
            {rows.length >= LIMIT ? ` — showing the first ${LIMIT}; refine the search to see more.` : ''}
          </p>
        )}
      </QueryState>
    </>
  )
}
