import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, ArrowLeft, Pencil } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'

import { PageHeader } from '@/components/common/PageHeader'
import { EmptyState, QueryState } from '@/components/common/QueryState'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useApi } from '@/data/api-context'
import type { CatalogItem, InventoryPositionRow, ProductDetail } from '@/data/models'
import { useAuth } from '@/features/auth/use-auth'
import { formatCurrency, formatDateTime, formatPercent, formatStock } from '@/lib/format'

import { attributeSummary, categoryLabel, taxRateLabel, TIER_LABELS, unitLabel } from './catalog-utils'
import { OptionSelect, StatusBadge } from './components'
import { CustomerPricesCard } from './CustomerPricesCard'
import { catalogKeys, useBrands, useCategories, useHsnCodes, useTaxRates, useUnits } from './queries'

export function ProductDetailPage() {
  const api = useApi()
  const { can } = useAuth()
  const { productId = '' } = useParams()
  const includeCost = can('costs.view')
  const product = useQuery({
    queryKey: catalogKeys.product(productId, includeCost),
    queryFn: () => api.catalog.getProduct(productId, { includeCost }),
    enabled: Boolean(productId),
  })

  return (
    <QueryState isLoading={product.isLoading} error={product.error} onRetry={() => void product.refetch()}>
      {product.data && <ProductDetailView product={product.data} showCost={includeCost} />}
    </QueryState>
  )
}

function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  )
}

function PriceCell({ price, min }: { price: number | null; min: number | null }) {
  return (
    <>
      <div>{formatCurrency(price)}</div>
      {min !== null && <div className="text-xs text-muted-foreground">min {formatCurrency(min)}</div>}
    </>
  )
}

function ProductDetailView({ product, showCost }: { product: ProductDetail; showCost: boolean }) {
  const api = useApi()
  const { can } = useAuth()
  const categories = useCategories()
  const brands = useBrands()
  const canSeeStock = can('inventory.view')
  const position = useQuery({
    queryKey: catalogKeys.inventoryPosition,
    queryFn: () => api.reports.inventoryPosition(),
    enabled: canSeeStock,
  })
  const units = useUnits()
  const hsnCodes = useHsnCodes()
  const taxRates = useTaxRates()
  const [historyVariant, setHistoryVariant] = useState('')

  const itemFilters = { productId: product.id, includeInactive: true }
  const items = useQuery({ queryKey: catalogKeys.items(itemFilters), queryFn: () => api.catalog.listItems(itemFilters) })
  const variantIds = product.variants.map((v) => v.id)
  const history = useQuery({ queryKey: catalogKeys.priceHistory(variantIds), queryFn: () => api.catalog.priceHistory(variantIds) })

  const itemById = new Map<string, CatalogItem>((items.data ?? []).map((i) => [i.variantId, i]))
  const skuById = new Map(product.variants.map((v) => [v.id, v.sku]))
  const allCategories = categories.data ?? []
  const category = allCategories.find((c) => c.id === product.categoryId)
  const unit = units.data?.find((u) => u.id === product.unitId)
  const hsn = hsnCodes.data?.find((h) => h.id === product.hsnCodeId)
  const taxRate = taxRates.data?.find((t) => t.id === product.taxRateId)
  const brand = brands.data?.find((b) => b.id === product.brandId)
  const uom = unit?.kind ?? items.data?.[0]?.uom ?? 'meter'
  const totalStock = (items.data ?? []).reduce((s, i) => s + i.stockQuantity, 0)

  const historyRows = (history.data ?? []).filter((h) => !historyVariant || h.variantId === historyVariant)

  return (
    <>
      <PageHeader
        title={product.name}
        description={`Code ${product.code}${category ? ` · ${categoryLabel(category, allCategories)}` : ''}`}
        actions={
          <>
            <Button asChild variant="outline">
              <Link to="/products">
                <ArrowLeft aria-hidden /> Products
              </Link>
            </Button>
            {can('catalog.manage') && (
              <Button asChild>
                <Link to={`/products/${product.id}/edit`}>
                  <Pencil aria-hidden /> Edit
                </Link>
              </Button>
            )}
          </>
        }
      />

      {!product.taxRateId && (
        <Alert className="mb-4">
          <AlertTriangle aria-hidden />
          <AlertTitle>No GST rate set</AlertTitle>
          <AlertDescription>This product cannot be billed until a GST rate is assigned.</AlertDescription>
        </Alert>
      )}

      <div className="grid gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Details</CardTitle>
            <CardAction>
              <StatusBadge active={product.isActive} />
            </CardAction>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
              <Info label="Category">{category ? categoryLabel(category, allCategories) : '—'}</Info>
              <Info label="Brand">{brand ? brand.name + (brand.isActive ? '' : ' (inactive)') : product.brandId ? '…' : '—'}</Info>
              <Info label="Unit">{unit ? unitLabel(unit) : '—'}</Info>
              <Info label="HSN code">{hsn ? `${hsn.code}${hsn.description ? ` — ${hsn.description}` : ''}` : '—'}</Info>
              <Info label="GST rate">
                {taxRate ? (
                  taxRateLabel(taxRate)
                ) : product.taxRateId ? (
                  formatPercent(items.data?.[0]?.gstRatePercent)
                ) : (
                  <span className="text-destructive">Not set</span>
                )}
              </Info>
              <Info label="Total stock">{items.data ? formatStock(totalStock, uom) : '—'}</Info>
              {product.description && (
                <div className="sm:col-span-2 lg:col-span-6">
                  <Info label="Description">
                    <span className="whitespace-pre-line">{product.description}</span>
                  </Info>
                </div>
              )}
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Variants</CardTitle>
            <CardDescription>{product.variants.length} variant(s). Prices are per {uom === 'meter' ? 'meter' : 'piece'}.</CardDescription>
          </CardHeader>
          <CardContent>
            <QueryState isLoading={items.isLoading} error={items.error}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>SKU</TableHead>
                    <TableHead>Attributes</TableHead>
                    {showCost && <TableHead className="text-right">Purchase cost</TableHead>}
                    <TableHead className="text-right">Retail</TableHead>
                    <TableHead className="text-right">Wholesale</TableHead>
                    <TableHead className="text-right">Stock</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {product.variants.map((v) => {
                    const item = itemById.get(v.id)
                    return (
                      <TableRow key={v.id}>
                        <TableCell className="font-mono text-xs">
                          {v.sku}
                          {v.barcode && <div className="text-muted-foreground">{v.barcode}</div>}
                        </TableCell>
                        <TableCell className="whitespace-normal">{item ? attributeSummary(item) : '—'}</TableCell>
                        {showCost && <TableCell className="text-right tabular-nums">{formatCurrency(v.purchaseCost ?? null)}</TableCell>}
                        <TableCell className="text-right tabular-nums">
                          <PriceCell price={v.retailPrice} min={v.retailMinPrice} />
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          <PriceCell price={v.wholesalePrice} min={v.wholesaleMinPrice} />
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {item ? formatStock(item.stockQuantity, item.uom) : '—'}
                          {item && item.uom === 'meter' && item.rollCount > 0 && (
                            <div className="text-xs text-muted-foreground">{item.rollCount} roll(s)</div>
                          )}
                        </TableCell>
                        <TableCell>
                          <StatusBadge active={v.isActive} />
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </QueryState>
          </CardContent>
        </Card>

        {canSeeStock && (
          <StockByLocationCard
            rows={(position.data ?? []).filter((r) => r.productId === product.id)}
            skus={product.variants.map((v) => ({ id: v.id, sku: v.sku }))}
            isLoading={position.isLoading}
            error={position.error}
          />
        )}

        {can('customers.view') && <CustomerPricesCard variants={product.variants} />}

        <Card>
          <CardHeader>
            <CardTitle>Price history</CardTitle>
            <CardDescription>Every price change is kept. The current price has no end date.</CardDescription>
            {product.variants.length > 1 && (
              <CardAction className="w-48">
                <OptionSelect
                  value={historyVariant}
                  onChange={setHistoryVariant}
                  options={product.variants.map((v) => ({ value: v.id, label: v.sku }))}
                  allowNone
                  noneLabel="All variants"
                  ariaLabel="Filter price history by variant"
                />
              </CardAction>
            )}
          </CardHeader>
          <CardContent>
            <QueryState isLoading={history.isLoading} error={history.error} onRetry={() => void history.refetch()}>
              {historyRows.length === 0 ? (
                <EmptyState title="No prices recorded" description="Prices set on the product form appear here with their effective dates." />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Variant</TableHead>
                      <TableHead>Tier</TableHead>
                      <TableHead className="text-right">Price</TableHead>
                      <TableHead className="text-right">Minimum</TableHead>
                      <TableHead>Effective from</TableHead>
                      <TableHead>Effective to</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {historyRows.map((h) => (
                      <TableRow key={`${h.variantId}-${h.tier}-${h.effectiveFrom}`}>
                        <TableCell className="font-mono text-xs">{skuById.get(h.variantId) ?? '—'}</TableCell>
                        <TableCell>{TIER_LABELS[h.tier]}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatCurrency(h.price)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatCurrency(h.minPrice)}</TableCell>
                        <TableCell>{formatDateTime(h.effectiveFrom)}</TableCell>
                        <TableCell>{h.effectiveTo ? formatDateTime(h.effectiveTo) : <Badge variant="secondary">Current</Badge>}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </QueryState>
          </CardContent>
        </Card>
      </div>
    </>
  )
}

/** Stock per variant × location the user may access (RLS-filtered inventory_position). */
function StockByLocationCard({
  rows,
  skus,
  isLoading,
  error,
}: {
  rows: InventoryPositionRow[]
  skus: { id: string; sku: string }[]
  isLoading: boolean
  error: unknown
}) {
  const locations = [...new Map(rows.map((r) => [r.warehouseId, { id: r.warehouseId, name: r.locationName, type: r.locationType }])).values()].sort(
    (a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'retail' ? -1 : 1),
  )
  const qty = new Map(rows.map((r) => [`${r.variantId}|${r.warehouseId}`, r]))
  const uom = rows[0]?.uom ?? 'piece'
  return (
    <Card>
      <CardHeader>
        <CardTitle>Stock by location</CardTitle>
        <CardDescription>Only locations you have access to are shown. Stock changes only through receipts, sales, transfers and adjustments.</CardDescription>
      </CardHeader>
      <CardContent>
        <QueryState isLoading={isLoading} error={error}>
          {locations.length === 0 ? (
            <EmptyState title="No stock recorded" description="Receive stock via Inventory → Receive once it has been counted." />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>SKU</TableHead>
                  {locations.map((l) => (
                    <TableHead key={l.id} className="text-right">
                      {l.name}
                      <div className="text-xs font-normal text-muted-foreground">{l.type === 'retail' ? 'Retail' : 'Warehouse'}</div>
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {skus.map((v) => (
                  <TableRow key={v.id}>
                    <TableCell className="font-mono text-xs">{v.sku}</TableCell>
                    {locations.map((l) => {
                      const r = qty.get(`${v.id}|${l.id}`)
                      return (
                        <TableCell key={l.id} className="text-right tabular-nums">
                          {r ? formatStock(r.quantity, r.uom) : formatStock(0, uom)}
                          {r?.rollCount ? <div className="text-xs text-muted-foreground">{r.rollCount} roll(s)</div> : null}
                        </TableCell>
                      )
                    })}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </QueryState>
      </CardContent>
    </Card>
  )
}
