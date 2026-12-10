import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, ArrowRightLeft, Info, PackageX, ScanLine, Search, Store, Warehouse } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useApi } from '@/data/api-context'
import type { CatalogItem, SaleChannel } from '@/data/models'
import type { SupplyType } from '@/domain/gst'
import { TAX_REVIEW_LABELS, type TaxReviewReason } from '@/domain/gst-treatment'
import type { InvoiceResult } from '@/domain/invoice'
import { quickCashOptions } from '@/domain/cash'
import { bpToPercent, paiseToRupees } from '@/domain/money'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { formatCurrency, formatStock } from '@/lib/format'
import { cn } from '@/lib/utils'

import { CHANNEL_THEME } from './channel-theme'
import { channelStock, priceFor, variantLabel } from './pos-logic'
import type { PosSession, Tender } from './use-pos-session'


export function ChannelBanner({ channel, pricesIncludeTax, canSwitch }: { channel: SaleChannel; pricesIncludeTax: boolean; canSwitch: boolean }) {
  const retail = channel === 'retail'
  const Icon = retail ? Store : Warehouse
  return (
    <div className={cn('mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border px-4 py-3', CHANNEL_THEME[channel].banner)} data-testid={`${channel}-pos-banner`}>
      <Icon className="size-7 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <h1 className="text-lg font-bold tracking-tight uppercase">{retail ? 'Retail billing' : 'Wholesale billing'}</h1>
        <p className="text-sm opacity-90">
          {retail ? 'Walk-in customers · retail prices · stock from the retail shop' : 'Business customers · wholesale prices · stock from the warehouse'}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline" className="border-current bg-background/60 text-xs">
          {pricesIncludeTax ? 'Prices include GST' : 'Prices exclude GST — GST added'}
        </Badge>
        {canSwitch && (
          <Button asChild size="sm" variant="outline" className="bg-background/70">
            <Link to={retail ? '/pos/wholesale' : '/pos/retail'}>
              <ArrowRightLeft /> {retail ? 'Wholesale billing' : 'Retail billing'}
            </Link>
          </Button>
        )}
      </div>
    </div>
  )
}

/** Product search / barcode scan, category & brand filters, product cards with variant selection. */
export function ProductBrowser({
  channel,
  ownerOverride,
  lowStockVariantIds,
  pricesIncludeTax,
  onAdd,
}: {
  channel: SaleChannel
  ownerOverride: boolean
  lowStockVariantIds: Set<string>
  pricesIncludeTax: boolean
  onAdd: (item: CatalogItem) => void
}) {
  const api = useApi()
  const theme = CHANNEL_THEME[channel]
  const [term, setTerm] = useState('')
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [brandId, setBrandId] = useState<string | null>(null)
  const [openProductId, setOpenProductId] = useState<string | null>(null)
  const debounced = useDebouncedValue(term.trim(), 200)

  const categories = useQuery({ queryKey: ['pos', 'categories'], queryFn: () => api.catalog.listCategories() })
  const brands = useQuery({ queryKey: ['pos', 'brands'], queryFn: () => api.brands.list() })
  const items = useQuery({
    queryKey: ['catalog', 'pos-browse', debounced, categoryId, brandId],
    queryFn: () => api.catalog.listItems({ search: debounced || undefined, categoryId: categoryId ?? undefined, brandId: brandId ?? undefined, limit: 300 }),
  })

  const visibleBrands = (brands.data ?? []).filter((b) => b.isActive && (!categoryId || b.categoryIds.includes(categoryId)))
  const products = useMemo(() => {
    const map = new Map<string, CatalogItem[]>()
    for (const item of items.data ?? []) map.set(item.productId, [...(map.get(item.productId) ?? []), item])
    return [...map.values()]
  }, [items.data])
  const openVariants = products.find((p) => p[0]?.productId === openProductId) ?? null

  const stockOf = (item: CatalogItem) => channelStock(item, channel, ownerOverride)
  const add = (item: CatalogItem) => {
    onAdd(item)
    setTerm('')
  }
  const onEnter = () => {
    const t = term.trim().toLowerCase()
    const all = items.data ?? []
    const exact = all.find((i) => i.sku.toLowerCase() === t || i.barcode?.toLowerCase() === t)
    if (exact) add(exact)
    else if (all.length === 1) add(all[0]!)
  }
  const basis = pricesIncludeTax ? 'incl. GST' : 'excl. GST'
  const where = ownerOverride ? 'in stock' : channel === 'retail' ? 'in shop' : 'in warehouse'

  const chip = (active: boolean) =>
    cn('shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors', active ? theme.chipActive : 'bg-background hover:bg-muted')

  return (
    <div className="grid gap-3">
      <div className="relative">
        <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" aria-hidden />
        <Input
          aria-label="Search products"
          placeholder="Search name, SKU, colour — or scan a barcode and press Enter"
          className="h-10 pl-8 text-base"
          value={term}
          autoFocus
          onChange={(e) => setTerm(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              onEnter()
            }
          }}
        />
        <ScanLine className="absolute top-3 right-2.5 size-4 text-muted-foreground" aria-hidden />
      </div>

      <div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Categories">
        <button type="button" className={chip(categoryId === null)} onClick={() => { setCategoryId(null); setBrandId(null) }}>
          All categories
        </button>
        {(categories.data ?? []).filter((c) => c.isActive).map((c) => (
          <button key={c.id} type="button" className={chip(categoryId === c.id)} onClick={() => { setCategoryId(c.id); setBrandId(null) }}>
            {c.name}
          </button>
        ))}
      </div>
      {visibleBrands.length > 0 && (
        <div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Brands">
          <button type="button" className={chip(brandId === null)} onClick={() => setBrandId(null)}>
            All brands
          </button>
          {visibleBrands.map((b) => (
            <button key={b.id} type="button" className={chip(brandId === b.id)} onClick={() => setBrandId(b.id)}>
              {b.name}
            </button>
          ))}
        </div>
      )}

      {openVariants && (
        <div className="rounded-lg border bg-muted/40 p-3" aria-label="Choose a variant">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-sm font-medium">Choose: {openVariants[0]!.productName}</p>
            <Button size="sm" variant="ghost" onClick={() => setOpenProductId(null)}>
              Close
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            {openVariants.map((v) => {
              const qty = stockOf(v)
              const price = priceFor(v, channel)
              return (
                <button
                  key={v.variantId}
                  type="button"
                  disabled={qty <= 0 || price === null}
                  onClick={() => add(v)}
                  className={cn('grid rounded-md border bg-background px-3 py-1.5 text-left text-xs disabled:opacity-50', theme.ring)}
                >
                  <span className="font-medium">{variantLabel(v)}</span>
                  <span className="tabular-nums">
                    {price === null ? `No ${channel} price` : formatCurrency(price)} · {qty > 0 ? `${formatStock(qty, v.uom)} ${where}` : 'out of stock'}
                    {qty > 0 && lowStockVariantIds.has(v.variantId) && ' · low'}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {items.isLoading ? (
        <p className="p-3 text-sm text-muted-foreground">Loading products…</p>
      ) : products.length === 0 ? (
        <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">No products match. Products are added under Products.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-2 md:grid-cols-3 2xl:grid-cols-4" aria-label="Products">
          {products.map((variants) => {
            const first = variants[0]!
            const prices = variants.map((v) => priceFor(v, channel)).filter((p): p is number => p !== null)
            const min = prices.length ? Math.min(...prices) : null
            const max = prices.length ? Math.max(...prices) : null
            const qty = variants.reduce((s, v) => s + stockOf(v), 0)
            const low = variants.some((v) => lowStockVariantIds.has(v.variantId) && stockOf(v) > 0)
            const single = variants.length === 1
            const disabled = qty <= 0 || min === null
            return (
              <li key={first.productId}>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => (single ? add(first) : setOpenProductId(first.productId))}
                  className={cn(
                    'flex h-full w-full flex-col gap-1 rounded-lg border bg-card p-2.5 text-left text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-55',
                    theme.ring,
                    openProductId === first.productId && 'ring-2 ring-offset-1',
                  )}
                >
                  <span className="line-clamp-2 font-medium leading-tight">{first.productName}</span>
                  <span className="text-xs text-muted-foreground">{[first.brandName, first.categoryName].filter(Boolean).join(' · ')}</span>
                  <span className="mt-auto flex items-end justify-between gap-1 pt-1">
                    <span className={cn('font-semibold tabular-nums', theme.accentText)}>
                      {min === null ? <span className="text-xs text-destructive">No {channel} price</span> : min === max ? formatCurrency(min) : <><span className="text-xs font-normal">from </span>{formatCurrency(min)}</>}
                      {min !== null && <span className="ml-1 text-[10px] font-normal text-muted-foreground">{basis}</span>}
                    </span>
                    <span className={cn('text-right text-[11px]', qty > 0 ? 'text-muted-foreground' : 'text-destructive')}>
                      {qty > 0 ? `${formatStock(qty, first.uom)}` : (
                        <span className="inline-flex items-center gap-0.5">
                          <PackageX className="size-3" aria-hidden /> Out of stock
                        </span>
                      )}
                      {low && <Badge variant="outline" className="ml-1 h-4 border-amber-500 px-1 text-[10px] text-amber-700">low</Badge>}
                    </span>
                  </span>
                  {!single && <span className="text-[11px] text-muted-foreground">{variants.length} variants — tap to choose</span>}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

/** Bill-level blockers (stop finalisation) and review flags. */
export function TaxNotices({ errors, reviewReasons }: { errors: string[]; reviewReasons: TaxReviewReason[] }) {
  if (errors.length === 0 && reviewReasons.length === 0) return null
  return (
    <div className="grid gap-2">
      {errors.length > 0 && (
        <Alert variant="destructive">
          <AlertTriangle />
          <AlertDescription>
            <ul className="list-disc pl-4">
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}
      {reviewReasons.map((r) => (
        <p key={r} className="flex items-start gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-2 py-1.5 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {TAX_REVIEW_LABELS[r]}
        </p>
      ))}
    </div>
  )
}

const money = (paise: number) => formatCurrency(paiseToRupees(paise))

/** Retail: shows the GST already contained in the price; the big number is what the customer pays. */
export function RetailTotals({ invoice, supplyType }: { invoice: InvoiceResult; supplyType: SupplyType | null }) {
  const t = invoice.totals
  return (
    <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-sm" aria-label="Bill totals">
      <dt>Items (price incl. GST)</dt>
      <dd className="text-right tabular-nums">{money(t.grossPaise)}</dd>
      {t.discountPaise > 0 && (
        <>
          <dt>Discount</dt>
          <dd className="text-right tabular-nums">− {money(t.discountPaise)}</dd>
        </>
      )}
      <dt className="text-muted-foreground">Taxable value</dt>
      <dd className="text-right text-muted-foreground tabular-nums">{money(t.taxablePaise)}</dd>
      <dt className="text-muted-foreground">
        GST included {supplyType === 'inter_state' ? '(IGST)' : `(CGST ${money(t.cgstPaise)} + SGST ${money(t.sgstPaise)})`}
      </dt>
      <dd className="text-right text-muted-foreground tabular-nums">{money(t.taxPaise)}</dd>
      {t.roundOffPaise !== 0 && (
        <>
          <dt className="text-muted-foreground">Round off</dt>
          <dd className="text-right text-muted-foreground tabular-nums">{money(t.roundOffPaise)}</dd>
        </>
      )}
      <dt className="border-t pt-2 text-base font-semibold">Customer pays</dt>
      <dd className="border-t pt-2 text-right text-2xl font-bold tabular-nums" data-testid="amount-payable">
        {money(t.grandTotalPaise)}
      </dd>
    </dl>
  )
}

/** Wholesale: taxable subtotal, GST per rate (CGST/SGST or IGST), invoice total, paid and balance. */
export function WholesaleTotals({
  invoice,
  supplyType,
  paidNowPaise,
  upiPaise = 0,
  balanceDuePaise,
}: {
  invoice: InvoiceResult
  supplyType: SupplyType | null
  paidNowPaise: number
  /** To be paid by UPI QR after saving (pending until verified). */
  upiPaise?: number
  balanceDuePaise: number
}) {
  const t = invoice.totals
  const inter = supplyType === 'inter_state'
  return (
    <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-sm" aria-label="Invoice totals">
      <dt>Gross (wholesale price × qty)</dt>
      <dd className="text-right tabular-nums">{money(t.grossPaise)}</dd>
      {t.discountPaise > 0 && (
        <>
          <dt>Discount</dt>
          <dd className="text-right tabular-nums">− {money(t.discountPaise)}</dd>
        </>
      )}
      <dt className="font-medium">Taxable subtotal</dt>
      <dd className="text-right font-medium tabular-nums" data-testid="taxable-subtotal">
        {money(t.taxablePaise)}
      </dd>
      {invoice.taxSummary.map((row) => (
        <TaxRows key={`${row.hsnCode}|${row.gstRateBp}`} ratePercent={bpToPercent(row.gstRateBp)} hsn={row.hsnCode} inter={inter} cgst={row.cgstPaise} sgst={row.sgstPaise} igst={row.igstPaise} />
      ))}
      {t.roundOffPaise !== 0 && (
        <>
          <dt className="text-muted-foreground">Round off</dt>
          <dd className="text-right text-muted-foreground tabular-nums">{money(t.roundOffPaise)}</dd>
        </>
      )}
      <dt className="border-t pt-2 text-base font-semibold">Invoice total</dt>
      <dd className="border-t pt-2 text-right text-2xl font-bold tabular-nums" data-testid="invoice-total">
        {money(t.grandTotalPaise)}
      </dd>
      <dt className="text-muted-foreground">Amount paid now</dt>
      <dd className="text-right tabular-nums">{money(paidNowPaise)}</dd>
      {upiPaise > 0 && (
        <>
          <dt className="text-muted-foreground">By UPI QR (pending until verified)</dt>
          <dd className="text-right tabular-nums">{money(upiPaise)}</dd>
        </>
      )}
      <dt className={cn(balanceDuePaise > 0 ? 'font-medium text-amber-700' : 'text-muted-foreground')}>Balance due (credit)</dt>
      <dd className={cn('text-right tabular-nums', balanceDuePaise > 0 && 'font-medium text-amber-700')}>{money(balanceDuePaise)}</dd>
    </dl>
  )
}

function TaxRows({ ratePercent, hsn, inter, cgst, sgst, igst }: { ratePercent: number; hsn: string | null; inter: boolean; cgst: number; sgst: number; igst: number }) {
  const tag = `${hsn ? `HSN ${hsn} · ` : ''}${ratePercent}%`
  return inter ? (
    <>
      <dt className="text-muted-foreground">IGST {ratePercent}% <span className="text-xs">({tag})</span></dt>
      <dd className="text-right tabular-nums">{money(igst)}</dd>
    </>
  ) : (
    <>
      <dt className="text-muted-foreground">CGST {ratePercent / 2}% <span className="text-xs">({tag})</span></dt>
      <dd className="text-right tabular-nums">{money(cgst)}</dd>
      <dt className="text-muted-foreground">SGST {ratePercent / 2}% <span className="text-xs">({tag})</span></dt>
      <dd className="text-right tabular-nums">{money(sgst)}</dd>
    </>
  )
}

const RETAIL_TENDERS: { value: Tender; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI QR' },
  { value: 'mixed', label: 'Cash + UPI' },
  { value: 'card', label: 'Card' },
  { value: 'bank_transfer', label: 'Bank' },
]
const WHOLESALE_TENDERS: { value: Tender; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI QR' },
  { value: 'mixed', label: 'Cash + UPI' },
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'cheque', label: 'Cheque' },
  { value: 'card', label: 'Card' },
  { value: 'credit', label: 'Full credit' },
]

export function PaymentPanel({ session }: { session: PosSession }) {
  const s = session
  const retail = s.channel === 'retail'
  const tenders = retail ? [...RETAIL_TENDERS, ...(s.customer?.creditAllowed ? [{ value: 'credit' as Tender, label: 'Credit' }] : [])] : WHOLESALE_TENDERS
  const theme = CHANNEL_THEME[s.channel]
  const cash = s.tender === 'cash' || s.tender === 'mixed'
  return (
    <div className="grid gap-2">
      <div className={cn('grid gap-1.5', retail ? 'grid-cols-3' : 'grid-cols-4')} role="radiogroup" aria-label="Payment method">
        {tenders.map((t) => (
          <button
            key={t.value}
            type="button"
            role="radio"
            aria-checked={s.tender === t.value}
            onClick={() => s.setTender(t.value)}
            className={cn('rounded-md border px-2 py-2 text-xs font-medium', s.tender === t.value ? theme.chipActive : 'hover:bg-muted')}
          >
            {t.label}
          </button>
        ))}
      </div>
      {!retail && (s.tender === 'cash' || s.tender === 'bank_transfer' || s.tender === 'cheque' || s.tender === 'card') && (
        <label className="grid gap-0.5 text-xs">
          Amount paid now (blank = full amount; the rest goes on credit)
          <Input aria-label="Amount paid now" inputMode="decimal" value={s.amountPaidNow} onChange={(e) => s.setAmountPaidNow(e.target.value)} />
        </label>
      )}
      {s.tender === 'mixed' && (
        <label className="grid gap-0.5 text-xs">
          Cash part (the rest is paid by UPI QR)
          <Input aria-label="Cash part" inputMode="decimal" value={s.cashPart} onChange={(e) => s.setCashPart(e.target.value)} />
        </label>
      )}
      {cash && s.cashBasisPaise > 0 && (
        <>
          <Input aria-label="Cash received" inputMode="decimal" placeholder={`Cash received (blank = exact ${money(s.cashBasisPaise)})`} value={s.cashReceived} onChange={(e) => s.setCashReceived(e.target.value)} />
          <div className="flex flex-wrap gap-1" role="group" aria-label="Quick cash amounts">
            {quickCashOptions(s.cashBasisPaise).map((p, i) => (
              <Button key={p} type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => s.setCashReceived(paiseToRupees(p).toFixed(2))}>
                {i === 0 ? 'Exact' : money(p)}
              </Button>
            ))}
          </div>
          {s.changeDuePaise !== null && (
            <p className="flex justify-between rounded-md bg-muted/60 px-2 py-1.5 text-sm">
              <span>Change to return</span>
              <strong className="tabular-nums" data-testid="pos-change">{money(s.changeDuePaise)}</strong>
            </p>
          )}
        </>
      )}
      {(s.tender === 'upi' || s.tender === 'mixed') && (
        <p className="text-xs text-muted-foreground">
          {s.upiPaise > 0 && <>UPI {money(s.upiPaise)}: </>}a QR for the exact amount due is shown after saving. The payment stays <strong>pending</strong> until it is
          verified against the bank UTR — the invoice is not marked paid before that.
        </p>
      )}
      {(s.tender === 'card' || s.tender === 'bank_transfer' || s.tender === 'cheque') && (
        <>
          <Input aria-label="Payment reference" placeholder="Reference (txn / cheque no.)" value={s.paymentRef} onChange={(e) => s.setPaymentRef(e.target.value)} />
          <p className="text-xs text-muted-foreground">
            Saved as <strong>pending verification</strong> — not counted as paid until verified against the bank statement.
          </p>
        </>
      )}
      {s.isCreditSale && s.customer && s.customer.creditAllowed && (
        <p className="text-xs text-muted-foreground">
          Credit: due in {s.customer.creditDays ?? s.settings.data?.defaultCreditDays} days; overdue interest{' '}
          {s.customer.interestRatePercent ?? s.settings.data?.overdueInterestRatePercent}% p.a.
        </p>
      )}
      {s.paymentErrors.map((e) => (
        <p key={e} className="text-xs text-destructive">{e}</p>
      ))}
    </div>
  )
}
