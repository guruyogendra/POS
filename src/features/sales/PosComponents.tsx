import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, BadgeCheck, Minus, Plus, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { NativeSelect } from '@/components/common/NativeSelect'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useApi } from '@/data/api-context'
import type { Customer, SaleChannel } from '@/data/models'
import { isValidGstin } from '@/domain/gst'
import { stateLabel } from '@/domain/indian-states'
import { suggestRollForCut } from '@/domain/rolls'
import { toMilli } from '@/domain/quantity'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { formatCurrency, formatStock } from '@/lib/format'
import { cn } from '@/lib/utils'

import type { LocationType } from '@/data/models'

import { priceFor, variantLabel, type CartLine, type LineEvaluation } from './pos-logic'

function safeMilli(value: string): number {
  try {
    return toMilli(value || '0')
  } catch {
    return 0
  }
}

/**
 * Source selector: a roll (meter items) or a stock location (piece items), limited to the
 * location types allowed for the channel. Auto-selects the preferred location when it has
 * stock, otherwise the location with the most stock / the best roll for the cut.
 */
export function SourceSelect({
  line,
  allowedTypes,
  preferredLocationId = null,
  onChange,
}: {
  line: CartLine
  allowedTypes: LocationType[]
  preferredLocationId?: string | null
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
      const atPreferred = rolls.data.filter((r) => r.warehouseId === preferredLocationId)
      const pool = atPreferred.length > 0 ? atPreferred : rolls.data
      const best =
        suggestRollForCut(
          pool.map((r) => ({ id: r.id, rollCode: r.rollCode, originalLengthMilli: toMilli(r.originalLength), remainingLengthMilli: toMilli(r.remainingLength), status: r.status })),
          Math.max(qty, 1),
        ) ?? null
      const roll = rolls.data.find((r) => r.id === best?.id)
      if (roll) onChange({ rollId: roll.id, rollCode: roll.rollCode, warehouseId: roll.warehouseId, available: roll.remainingLength })
    }
    if (!isMeter && levels.data) {
      autoPicked.current = true
      const best = pieceLevels.find((l) => l.warehouseId === preferredLocationId) ?? [...pieceLevels].sort((a, b) => b.quantity - a.quantity)[0]
      if (best) onChange({ warehouseId: best.warehouseId, available: best.quantity })
    }
  }, [isMeter, rolls.data, levels.data, pieceLevels, line.quantity, onChange, preferredLocationId])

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

export interface LineAmounts {
  taxable: number
  tax: number
  total: number
}

/** Editable cart line. `variant="retail"` is compact (fast counter use); `variant="wholesale"` shows the tax columns. */
export function CartLineEditor({
  line,
  evaluation,
  amounts,
  channel,
  allowedTypes,
  preferredLocationId,
  canNegotiate,
  pricesIncludeTax,
  variant,
  onChange,
  onRemove,
}: {
  line: CartLine
  evaluation: LineEvaluation | undefined
  amounts: LineAmounts | null
  channel: SaleChannel
  allowedTypes: LocationType[]
  preferredLocationId?: string | null
  canNegotiate: boolean
  pricesIncludeTax: boolean
  variant: 'retail' | 'wholesale'
  onChange: (patch: Partial<CartLine>) => void
  onRemove: () => void
}) {
  const [showOptions, setShowOptions] = useState(false)
  const unit = line.item.uom === 'meter' ? 'm' : 'pcs'
  const perUnit = line.item.uom === 'meter' ? 'm' : 'pc'
  const isPiece = line.item.uom === 'piece'
  const qtyNumber = Number(line.quantity)
  const step = (delta: number) => {
    const next = Math.max(1, (Number.isFinite(qtyNumber) ? Math.floor(qtyNumber) : 1) + delta)
    onChange({ quantity: String(next) })
  }
  const label = variantLabel(line.item)
  const discountValue = line.discountTouched ? line.discountPercent : (evaluation?.effectiveDiscountPercent ?? line.discountPercent)
  const hasErrors = (evaluation?.errors.length ?? 0) > 0
  const basis = pricesIncludeTax ? 'incl. GST' : '+ GST'

  const options = (
    <div className="grid gap-2 sm:grid-cols-4">
      {variant === 'retail' && !isPiece && (
        <label className="grid gap-0.5 text-xs">
          Qty ({unit})
          <Input aria-label={`Quantity ${line.item.sku}`} inputMode="decimal" value={line.quantity} onChange={(e) => onChange({ quantity: e.target.value })} />
        </label>
      )}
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
        <Input aria-label={`Discount percent ${line.item.sku}`} inputMode="decimal" value={discountValue} onChange={(e) => onChange({ discountPercent: e.target.value, discountTouched: true })} />
      </label>
      <label className="grid gap-0.5 text-xs">
        Discount ₹
        <Input aria-label={`Discount amount ${line.item.sku}`} inputMode="decimal" value={line.discountAmount} onChange={(e) => onChange({ discountAmount: e.target.value, discountTouched: true })} />
      </label>
    </div>
  )

  const messages = (
    <>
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
    </>
  )

  if (variant === 'retail') {
    return (
      <div className={cn('grid gap-2 rounded-lg border bg-card p-2.5', hasErrors && 'border-destructive/50')} data-testid="cart-line">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium leading-tight">{line.item.productName}</p>
            <p className="truncate text-xs text-muted-foreground">
              {label} · {formatCurrency(evaluation?.unitPrice ?? priceFor(line.item, channel))}/{perUnit} {basis} · GST {line.item.gstRatePercent ?? '—'}%
            </p>
          </div>
          <span className="font-semibold tabular-nums">{amounts ? formatCurrency(amounts.total) : '—'}</span>
          <Button size="icon" variant="ghost" className="size-7" aria-label={`Remove ${line.item.sku}`} onClick={onRemove}>
            <Trash2 />
          </Button>
        </div>
        <div className="flex items-center gap-2">
          {isPiece ? (
            <div className="inline-flex items-center rounded-md border" role="group" aria-label={`Quantity ${line.item.sku}`}>
              <Button size="icon" variant="ghost" className="size-8" aria-label="Decrease quantity" onClick={() => step(-1)} disabled={qtyNumber <= 1}>
                <Minus />
              </Button>
              <Input
                aria-label={`Quantity ${line.item.sku}`}
                inputMode="numeric"
                className="h-8 w-12 border-0 text-center shadow-none focus-visible:ring-0"
                value={line.quantity}
                onChange={(e) => onChange({ quantity: e.target.value })}
              />
              <Button size="icon" variant="ghost" className="size-8" aria-label="Increase quantity" onClick={() => step(1)}>
                <Plus />
              </Button>
            </div>
          ) : (
            <span className="shrink-0 text-xs font-medium">{line.quantity} m</span>
          )}
          <div className="min-w-0 flex-1 [&_select]:h-8 [&_select]:text-xs">
            <SourceSelect key={allowedTypes.join(',')} line={line} allowedTypes={allowedTypes} preferredLocationId={preferredLocationId} onChange={onChange} />
          </div>
        </div>
        <Button size="sm" variant="link" className="h-auto justify-self-start p-0 text-xs" onClick={() => setShowOptions((v) => !v)} aria-expanded={showOptions}>
          {showOptions ? 'Hide options' : !isPiece ? 'Change metres / discount' : 'Discount / special price'}
        </Button>
        {showOptions && options}
        {messages}
      </div>
    )
  }

  return (
    <div className={cn('grid gap-2 rounded-lg border bg-card p-3', hasErrors && 'border-destructive/50')} data-testid="cart-line">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium leading-tight">{line.item.productName}</p>
          <p className="text-xs text-muted-foreground">
            {label} · HSN {line.item.hsnCode ?? <span className="text-destructive">not set</span>} · GST {line.item.gstRatePercent ?? '—'}% · wholesale{' '}
            {formatCurrency(priceFor(line.item, channel))}/{perUnit} {basis}
          </p>
        </div>
        <Button size="icon" variant="ghost" className="size-7" aria-label={`Remove ${line.item.sku}`} onClick={onRemove}>
          <Trash2 />
        </Button>
      </div>
      <div className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_1fr_1fr]">
        <label className="grid gap-0.5 text-xs">
          {line.item.uom === 'meter' ? 'Cut from roll' : 'Warehouse'}
          <SourceSelect key={`${allowedTypes.join(',')}:${preferredLocationId ?? ''}`} line={line} allowedTypes={allowedTypes} preferredLocationId={preferredLocationId} onChange={onChange} />
        </label>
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
          <Input aria-label={`Discount percent ${line.item.sku}`} inputMode="decimal" value={discountValue} onChange={(e) => onChange({ discountPercent: e.target.value, discountTouched: true })} />
        </label>
        <label className="grid gap-0.5 text-xs">
          Discount ₹
          <Input aria-label={`Discount amount ${line.item.sku}`} inputMode="decimal" value={line.discountAmount} onChange={(e) => onChange({ discountAmount: e.target.value, discountTouched: true })} />
        </label>
      </div>
      <dl className="grid grid-cols-3 gap-2 rounded-md bg-muted/50 px-2 py-1.5 text-xs tabular-nums">
        <div>
          <dt className="text-muted-foreground">Taxable value</dt>
          <dd className="font-medium">{amounts ? formatCurrency(amounts.taxable) : '—'}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">GST</dt>
          <dd className="font-medium">{amounts ? formatCurrency(amounts.tax) : '—'}</dd>
        </div>
        <div className="text-right">
          <dt className="text-muted-foreground">Line total</dt>
          <dd className="font-semibold">{amounts ? formatCurrency(amounts.total) : '—'}</dd>
        </div>
      </dl>
      {line.available !== null && <p className="text-xs text-muted-foreground">{formatStock(line.available, line.item.uom)} available at the selected source</p>}
      {messages}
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
    const gstinOk = customer.gstin ? isValidGstin(customer.gstin) : null
    const address = [customer.addressLine1, customer.addressLine2, customer.city, customer.pincode].filter(Boolean).join(', ')
    return (
      <div className="flex items-start justify-between gap-2 rounded-md border p-2.5 text-sm">
        <div className="grid gap-0.5">
          <p className="font-medium">{customer.businessName?.trim() || customer.name}</p>
          {customer.businessName?.trim() && customer.businessName.trim() !== customer.name && <p className="text-xs text-muted-foreground">Contact: {customer.name}</p>}
          <p className="text-xs">
            {customer.gstin ? (
              <span className={cn('inline-flex items-center gap-1 font-mono', gstinOk ? 'text-foreground' : 'text-destructive')}>
                {gstinOk && <BadgeCheck className="size-3.5 text-emerald-600" aria-hidden />}
                GSTIN {customer.gstin}
                {!gstinOk && ' — fails format/checksum'}
              </span>
            ) : (
              <span className="text-muted-foreground">Unregistered (no GSTIN) — B2C invoice</span>
            )}
          </p>
          <p className="text-xs text-muted-foreground">State: {stateLabel(customer.stateCode)}</p>
          {address && <p className="text-xs text-muted-foreground">{address}</p>}
          {customer.phone && <p className="text-xs text-muted-foreground">{customer.phone}</p>}
          <div className="mt-1 flex flex-wrap gap-1">
            {customer.creditAllowed ? <Badge variant="secondary">Credit allowed{customer.creditLimit !== null ? ` · limit ${formatCurrency(customer.creditLimit)}` : ''}</Badge> : <Badge variant="outline">Cash customer</Badge>}
          </div>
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
                {c.businessName?.trim() || c.name}{' '}
                <span className="text-xs text-muted-foreground">
                  {[c.phone, c.customerType, c.gstin ? `GSTIN ${c.gstin}` : 'unregistered'].filter(Boolean).join(' · ')}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
