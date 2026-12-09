import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, ScanLine, Search, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { NativeSelect } from '@/components/common/NativeSelect'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useApi } from '@/data/api-context'
import type { CatalogItem, Customer, SaleChannel } from '@/data/models'
import { suggestRollForCut } from '@/domain/rolls'
import { toMilli } from '@/domain/quantity'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { formatCurrency, formatStock } from '@/lib/format'

import type { LocationType } from '@/data/models'

import { channelStock, priceFor, type CartLine, type LineEvaluation } from './pos-logic'

function safeMilli(value: string): number {
  try {
    return toMilli(value || '0')
  } catch {
    return 0
  }
}

/** Product search with barcode/SKU scan support: pressing Enter adds an exact SKU/barcode match or the only result. */
export function ProductSearch({
  channel,
  ownerOverride,
  lowStockVariantIds,
  onAdd,
}: {
  channel: SaleChannel
  ownerOverride: boolean
  lowStockVariantIds: Set<string>
  onAdd: (item: CatalogItem) => void
}) {
  const api = useApi()
  const [term, setTerm] = useState('')
  const debounced = useDebouncedValue(term.trim(), 200)
  const results = useQuery({
    queryKey: ['catalog', 'pos-search', debounced],
    queryFn: () => api.catalog.listItems({ search: debounced, limit: 30 }),
    enabled: debounced.length > 0,
  })
  const items = results.data ?? []

  const add = (item: CatalogItem) => {
    onAdd(item)
    setTerm('')
  }
  const onEnter = () => {
    const exact = items.find((i) => i.sku.toLowerCase() === term.trim().toLowerCase() || i.barcode?.toLowerCase() === term.trim().toLowerCase())
    if (exact) add(exact)
    else if (items.length === 1) add(items[0]!)
  }

  return (
    <div className="grid gap-2">
      <div className="relative">
        <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" aria-hidden />
        <Input
          aria-label="Search products"
          placeholder="Search name, SKU or scan barcode…"
          className="pl-8"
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
        <ScanLine className="absolute top-2.5 right-2.5 size-4 text-muted-foreground" aria-hidden />
      </div>
      {debounced && (
        <ul className="max-h-72 divide-y overflow-y-auto rounded-md border" aria-label="Search results">
          {results.isLoading && <li className="p-3 text-sm text-muted-foreground">Searching…</li>}
          {!results.isLoading && items.length === 0 && <li className="p-3 text-sm text-muted-foreground">No matching products</li>}
          {items.map((item) => {
            const price = priceFor(item, channel)
            return (
              <li key={item.variantId}>
                <button type="button" className="flex w-full items-center justify-between gap-3 p-2.5 text-left text-sm hover:bg-muted" onClick={() => add(item)}>
                  <span>
                    <span className="font-medium">{item.productName}</span>
                    <span className="block text-xs text-muted-foreground">
                      {item.sku}
                      {[item.colour, item.design, item.width, item.fabricCount].filter(Boolean).map((a) => ` · ${a}`)}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="block tabular-nums">{price === null ? <span className="text-destructive">No {channel} price</span> : `${formatCurrency(price)}/${item.uom === 'meter' ? 'm' : 'pc'}`}</span>
                    {(() => {
                      const qty = channelStock(item, channel, ownerOverride)
                      return (
                        <span className={`block text-xs ${qty > 0 ? 'text-muted-foreground' : 'text-destructive'}`}>
                          {qty > 0 ? `${formatStock(qty, item.uom)} ${ownerOverride ? 'in stock' : channel === 'retail' ? 'in shop' : 'in warehouse'}` : 'Out of stock'}
                          {qty > 0 && lowStockVariantIds.has(item.variantId) && ' · low stock'}
                        </span>
                      )
                    })()}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

/** Source selector: a roll (meter items) or a warehouse (piece items). Auto-selects a sensible default. */
function SourceSelect({
  line,
  allowedTypes,
  onChange,
}: {
  line: CartLine
  allowedTypes: LocationType[]
  onChange: (patch: Partial<CartLine>) => void
}) {
  const api = useApi()
  const isMeter = line.item.uom === 'meter'
  const rolls = useQuery({
    queryKey: ['inventory', 'pos-rolls', line.item.variantId],
    queryFn: () => api.inventory.listRolls({ variantId: line.item.variantId, statuses: ['available', 'remnant'] }),
    enabled: isMeter,
    // Only rolls at locations allowed for this channel (the database enforces the same rule).
    select: (rows) => rows.filter((r) => allowedTypes.includes(r.locationType)),
  })
  const levels = useQuery({
    queryKey: ['inventory', 'pos-levels'],
    queryFn: () => api.inventory.stockLevels(),
    enabled: !isMeter,
  })
  const pieceLevels = (levels.data ?? []).filter(
    (l) => l.variantId === line.item.variantId && l.uom === 'piece' && allowedTypes.includes(l.locationType) && l.quantity > 0,
  )
  const autoPicked = useRef(false)

  useEffect(() => {
    if (autoPicked.current) return
    if (isMeter && rolls.data) {
      autoPicked.current = true
      const qty = safeMilli(line.quantity)
      const best =
        suggestRollForCut(
          rolls.data.map((r) => ({ id: r.id, rollCode: r.rollCode, originalLengthMilli: toMilli(r.originalLength), remainingLengthMilli: toMilli(r.remainingLength), status: r.status })),
          Math.max(qty, 1),
        ) ?? null
      const roll = rolls.data.find((r) => r.id === best?.id)
      if (roll) onChange({ rollId: roll.id, rollCode: roll.rollCode, warehouseId: roll.warehouseId, available: roll.remainingLength })
    }
    if (!isMeter && levels.data) {
      autoPicked.current = true
      const best = [...pieceLevels].sort((a, b) => b.quantity - a.quantity)[0]
      if (best) onChange({ warehouseId: best.warehouseId, available: best.quantity })
    }
  }, [isMeter, rolls.data, levels.data, pieceLevels, line.quantity, onChange])

  if (isMeter) {
    return (
      <NativeSelect
        aria-label={`Roll for ${line.item.sku}`}
        value={line.rollId ?? ''}
        onChange={(e) => {
          const roll = rolls.data?.find((r) => r.id === e.target.value)
          onChange(roll ? { rollId: roll.id, rollCode: roll.rollCode, warehouseId: roll.warehouseId, available: roll.remainingLength } : { rollId: null, rollCode: null, warehouseId: null, available: null })
        }}
      >
        <option value="">{rolls.isLoading ? 'Loading rolls…' : rolls.data?.length ? 'Select roll…' : 'No rolls at permitted locations'}</option>
        {rolls.data?.map((r) => (
          <option key={r.id} value={r.id}>
            {r.rollCode} · {r.warehouseName} · {formatStock(r.remainingLength, 'meter')}
            {r.status === 'remnant' ? ' (remnant)' : ''}
          </option>
        ))}
      </NativeSelect>
    )
  }
  return (
    <NativeSelect
      aria-label={`Stock location for ${line.item.sku}`}
      value={line.warehouseId ?? ''}
      onChange={(e) => {
        const lvl = pieceLevels.find((l) => l.warehouseId === e.target.value)
        onChange({ warehouseId: lvl?.warehouseId ?? null, available: lvl?.quantity ?? null })
      }}
    >
      <option value="">{levels.isLoading ? 'Loading…' : pieceLevels.length ? 'Select location…' : 'No stock at permitted locations'}</option>
      {pieceLevels.map((l) => (
        <option key={l.warehouseId} value={l.warehouseId}>
          {l.warehouseName} · {formatStock(l.quantity, 'piece')}
        </option>
      ))}
    </NativeSelect>
  )
}

export function CartLineEditor({
  line,
  evaluation,
  lineTotal,
  channel,
  allowedTypes,
  canNegotiate,
  onChange,
  onRemove,
}: {
  line: CartLine
  evaluation: LineEvaluation | undefined
  lineTotal: number | null
  channel: SaleChannel
  allowedTypes: LocationType[]
  canNegotiate: boolean
  onChange: (patch: Partial<CartLine>) => void
  onRemove: () => void
}) {
  const unit = line.item.uom === 'meter' ? 'm' : 'pcs'
  return (
    <div className="grid gap-2 rounded-md border p-3" data-testid="cart-line">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-medium">{line.item.productName}</p>
          <p className="text-xs text-muted-foreground">
            {line.item.sku} · {channel} list {formatCurrency(priceFor(line.item, channel))}/{line.item.uom === 'meter' ? 'm' : 'pc'} · GST {line.item.gstRatePercent ?? '—'}%
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="font-semibold tabular-nums">{lineTotal === null ? '—' : formatCurrency(lineTotal)}</span>
          <Button size="icon" variant="ghost" aria-label={`Remove ${line.item.sku}`} onClick={onRemove}>
            <Trash2 />
          </Button>
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_1fr_1fr]">
        <SourceSelect key={allowedTypes.join(',')} line={line} allowedTypes={allowedTypes} onChange={onChange} />
        <label className="grid gap-0.5 text-xs">
          Qty ({unit})
          <Input aria-label={`Quantity ${line.item.sku}`} inputMode="decimal" value={line.quantity} onChange={(e) => onChange({ quantity: e.target.value })} />
        </label>
        <label className="grid gap-0.5 text-xs">
          Negotiated price
          <Input
            aria-label={`Negotiated price ${line.item.sku}`}
            inputMode="decimal"
            placeholder="—"
            disabled={!canNegotiate}
            value={line.negotiatedPrice}
            onChange={(e) => onChange({ negotiatedPrice: e.target.value, customerPriceApplied: false })}
          />
        </label>
        <label className="grid gap-0.5 text-xs">
          Discount %
          <Input aria-label={`Discount percent ${line.item.sku}`} inputMode="decimal" value={line.discountTouched ? line.discountPercent : (evaluation?.effectiveDiscountPercent ?? line.discountPercent)} onChange={(e) => onChange({ discountPercent: e.target.value, discountTouched: true })} />
        </label>
        <label className="grid gap-0.5 text-xs">
          Discount ₹
          <Input aria-label={`Discount amount ${line.item.sku}`} inputMode="decimal" value={line.discountAmount} onChange={(e) => onChange({ discountAmount: e.target.value, discountTouched: true })} />
        </label>
      </div>
      {line.customerPriceApplied && <p className="text-xs text-sky-700">Customer's agreed price applied (minimum-price rules still apply).</p>}
      {evaluation?.bulkRule && (
        <p className="text-xs text-emerald-700">
          <Badge variant="secondary">Bulk</Badge> {evaluation.bulkRule.name}: {evaluation.bulkRule.discountPercent}% from {evaluation.bulkRule.minQuantity} {unit}
          {line.discountTouched ? ' (manual discount entered — not auto-applied)' : ' — applied automatically'}
        </p>
      )}
      {evaluation?.warnings.map((w) => (
        <p key={w} className="text-xs text-amber-700">{w}</p>
      ))}
      {evaluation?.errors.map((e) => (
        <p key={e} className="flex items-center gap-1 text-xs text-destructive">
          <AlertTriangle className="size-3" aria-hidden /> {e}
        </p>
      ))}
    </div>
  )
}

export function CustomerPicker({
  channel,
  customer,
  onSelect,
}: {
  channel: SaleChannel
  customer: Customer | null
  onSelect: (c: Customer | null) => void
}) {
  const api = useApi()
  const [term, setTerm] = useState('')
  const debounced = useDebouncedValue(term.trim(), 200)
  const results = useQuery({
    queryKey: ['customers', 'pos-search', debounced],
    queryFn: () => api.customers.list(debounced),
    enabled: debounced.length > 0,
  })
  if (customer) {
    return (
      <div className="flex items-start justify-between gap-2 rounded-md border p-2.5 text-sm">
        <div>
          <p className="font-medium">{customer.name}</p>
          <p className="text-xs text-muted-foreground">
            {customer.customerType} · {customer.phone ?? 'no phone'} · state {customer.stateCode ?? '—'}
            {customer.gstin && ` · GSTIN ${customer.gstin}`}
          </p>
          {customer.creditAllowed ? <Badge variant="secondary">Credit allowed</Badge> : <Badge variant="outline">Cash customer</Badge>}
        </div>
        <Button size="sm" variant="ghost" onClick={() => onSelect(null)}>
          Change
        </Button>
      </div>
    )
  }
  return (
    <div className="grid gap-1">
      <Input aria-label="Search customers" placeholder={channel === 'wholesale' ? 'Search wholesale customer…' : 'Search customer (optional)…'} value={term} onChange={(e) => setTerm(e.target.value)} />
      {debounced && (
        <ul className="max-h-48 divide-y overflow-y-auto rounded-md border text-sm">
          {results.data?.length === 0 && <li className="p-2 text-muted-foreground">No customers found</li>}
          {results.data?.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                className="w-full p-2 text-left hover:bg-muted"
                onClick={() => {
                  onSelect(c)
                  setTerm('')
                }}
              >
                {c.name} <span className="text-xs text-muted-foreground">{c.phone} · {c.customerType}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
