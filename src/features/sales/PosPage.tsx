import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Info, ShoppingBag } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { FormField } from '@/components/common/FormField'
import { PageHeader } from '@/components/common/PageHeader'
import { EmptyState, QueryState } from '@/components/common/QueryState'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useApi } from '@/data/api-context'
import { errorMessage } from '@/data/errors'
import type { CatalogItem, Customer, PaymentMethod, SaleChannel } from '@/data/models'
import { paiseToRupees, rupeesToPaise } from '@/domain/money'
import { RequirePermission } from '@/features/auth/RequirePermission'
import { useAuth } from '@/features/auth/use-auth'
import { formatCurrency } from '@/lib/format'
import { cn } from '@/lib/utils'

import { InvoiceDocument } from './InvoiceDocument'
import { CartLineEditor, CustomerPicker, ProductSearch } from './PosComponents'
import { allowedLocationTypes, evaluateCart, toSaleDraft, type CartLine, type PosContext } from './pos-logic'
import { previewToInvoiceDetail } from './pos-preview'

type Tender = PaymentMethod | 'credit'

const TENDERS: { value: Tender; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
  { value: 'card', label: 'Card' },
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'cheque', label: 'Cheque' },
  { value: 'credit', label: 'Credit (pay later)' },
]

let keySeq = 0

export function PosPage() {
  const api = useApi()
  const { can, profile, isPreview } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const [channel, setChannel] = useState<SaleChannel>('retail')
  const [lines, setLines] = useState<CartLine[]>([])
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [walkInName, setWalkInName] = useState('')
  const [placeOfSupply, setPlaceOfSupply] = useState('')
  const [billDiscount, setBillDiscount] = useState('')
  const [tender, setTender] = useState<Tender>('cash')
  const [cashReceived, setCashReceived] = useState('')
  const [paymentRef, setPaymentRef] = useState('')
  const [notes, setNotes] = useState('')
  const [previewOpen, setPreviewOpen] = useState(false)
  /** Owner-only: explicitly sell from the other channel's stock (also enforced in the database). */
  const [ownerOverride, setOwnerOverride] = useState(false)
  const allowedTypes = allowedLocationTypes(channel, ownerOverride)

  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api.settings.get() })
  const bulkRules = useQuery({ queryKey: ['catalog', 'bulk-rules'], queryFn: () => api.catalog.listBulkRules() })
  const limits = useQuery({ queryKey: ['settings', 'discount-limits'], queryFn: () => api.settings.listDiscountLimits() })
  const lowStock = useQuery({ queryKey: ['inventory', 'low-stock', 'pos'], queryFn: () => api.reorder.lowStock(), enabled: can('inventory.view') })
  const lowStockVariantIds = useMemo(
    () => new Set((lowStock.data ?? []).filter((r) => allowedTypes.includes(r.locationType)).map((r) => r.variantId)),
    [lowStock.data, allowedTypes],
  )
  const customerPrices = useQuery({
    queryKey: ['customers', 'prices', customer?.id],
    queryFn: () => api.customerPrices.list({ customerId: customer!.id }),
    enabled: Boolean(customer) && can('customers.view'),
  })
  const customerPriceOf = (variantId: string) => customerPrices.data?.find((p) => p.variantId === variantId)?.price ?? null

  const effectivePos = placeOfSupply.trim() || customer?.stateCode || settings.data?.stateCode || null
  const ctx: PosContext = useMemo(
    () => ({
      channel,
      sellerStateCode: settings.data?.stateCode ?? null,
      placeOfSupplyStateCode: effectivePos,
      pricesIncludeTax: settings.data?.pricesIncludeTax ?? false,
      roundOffToRupee: settings.data?.roundOffInvoiceTotal ?? true,
      billDiscount,
      bulkRules: (bulkRules.data ?? []).filter((r) => r.isActive),
      roleDiscountLimitPercent: limits.data?.find((l) => l.role === profile?.role)?.maxDiscountPercent ?? null,
      canNegotiate: can('sales.negotiate_price'),
      canApproveBelowMinimum: can('sales.approve_below_minimum'),
    }),
    [channel, settings.data, effectivePos, billDiscount, bulkRules.data, limits.data, profile?.role, can],
  )
  const evaluation = useMemo(() => evaluateCart(lines, ctx), [lines, ctx])
  const invoice = evaluation.invoice
  const grandTotal = invoice ? paiseToRupees(invoice.totals.grandTotalPaise) : 0

  const addItem = useCallback((item: CatalogItem) => {
    const agreed = can('sales.negotiate_price') ? customerPrices.data?.find((p) => p.variantId === item.variantId)?.price : undefined
    setLines((prev) => [
      ...prev,
      {
        key: `l${++keySeq}`,
        item,
        quantity: '1',
        negotiatedPrice: agreed === undefined ? '' : String(agreed),
        customerPriceApplied: agreed !== undefined,
        discountPercent: '',
        discountAmount: '',
        discountTouched: false,
        rollId: null,
        rollCode: null,
        warehouseId: null,
        available: null,
      },
    ])
  }, [can, customerPrices.data])

  /** Stock sources differ per channel: clear selected rolls/locations when the channel or override changes. */
  const switchSources = (nextChannel: SaleChannel, nextOverride: boolean) => {
    setChannel(nextChannel)
    setOwnerOverride(nextOverride)
    setLines((prev) => prev.map((l) => ({ ...l, rollId: null, rollCode: null, warehouseId: null, available: null })))
  }

  /** Apply (or remove) customer-specific prices when the customer changes. */
  const selectCustomer = (c: Customer | null) => {
    setCustomer(c)
    if (!c) setLines((prev) => prev.map((l) => (l.customerPriceApplied ? { ...l, negotiatedPrice: '', customerPriceApplied: false } : l)))
  }
  const applyCustomerPrices = () => {
    if (!can('sales.negotiate_price')) return
    setLines((prev) =>
      prev.map((l) => {
        if (l.negotiatedPrice && !l.customerPriceApplied) return l
        const p = customerPriceOf(l.item.variantId)
        return p === null ? { ...l, negotiatedPrice: l.customerPriceApplied ? '' : l.negotiatedPrice, customerPriceApplied: false } : { ...l, negotiatedPrice: String(p), customerPriceApplied: true }
      }),
    )
  }
  const updateLine = useCallback((key: string, patch: Partial<CartLine>) => {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  }, [])

  const creditBlocked = tender === 'credit' && !customer?.creditAllowed
  const cashShort = tender === 'cash' && cashReceived.trim() !== '' && Number(cashReceived) < grandTotal
  const canSave = evaluation.canSubmit && !creditBlocked && !(channel === 'wholesale' && !can('sales.wholesale'))

  const reset = () => {
    setLines([])
    setCustomer(null)
    setWalkInName('')
    setPlaceOfSupply('')
    setBillDiscount('')
    setTender('cash')
    setCashReceived('')
    setPaymentRef('')
    setNotes('')
  }

  const save = useMutation({
    mutationFn: async () => {
      const draft = toSaleDraft(lines, ctx, { customerId: customer?.id ?? null, customerName: customer ? null : walkInName }, tender === 'credit', notes, evaluation)
      const invoiceId = await api.sales.createInvoice(draft)
      let paymentNote: string | null = null
      if (tender !== 'credit') {
        try {
          // Amount comes from the SERVER-computed invoice, not the client preview.
          const saved = await api.sales.getInvoice(invoiceId)
          await api.payments.record({ method: tender, amount: saved.grandTotal, invoiceId, reference: paymentRef || null })
          paymentNote = tender === 'cash' ? 'Cash received and recorded.' : `${tender.toUpperCase()} payment recorded as PENDING VERIFICATION.`
        } catch (e) {
          paymentNote = `Invoice saved, but the payment could not be recorded: ${errorMessage(e)}. Record it from Payments.`
        }
      }
      return { invoiceId, paymentNote }
    },
    onSuccess: async ({ invoiceId, paymentNote }) => {
      toast.success('Invoice saved', { description: paymentNote ?? 'Credit sale — added to the customer ledger.' })
      setPreviewOpen(false)
      reset()
      await Promise.all(['invoices', 'inventory', 'catalog', 'dashboard', 'payments', 'credit', 'customers'].map((k) => queryClient.invalidateQueries({ queryKey: [k] })))
      navigate(`/invoices/${invoiceId}`)
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const previewDetail =
    invoice && settings.data && evaluation.supplyType
      ? previewToInvoiceDetail({
          result: invoice,
          settings: settings.data,
          channel,
          supplyType: evaluation.supplyType,
          placeOfSupplyStateCode: effectivePos ?? '—',
          customer,
          walkInName,
          isCreditSale: tender === 'credit',
          notes,
        })
      : null

  return (
    <RequirePermission anyOf={['sales.create']}>
      <PageHeader
        title="Billing / POS"
        description={
          channel === 'retail'
            ? 'Retail sale — stock is taken from the retail shop. Totals are recalculated by the server on save.'
            : 'Wholesale sale — stock is taken from the warehouse. Totals are recalculated by the server on save.'
        }
        actions={
          <div className="inline-flex rounded-md border p-0.5" role="group" aria-label="Sale type">
            {(['retail', 'wholesale'] as const).map((c) => (
              <Button
                key={c}
                size="sm"
                variant={channel === c ? 'default' : 'ghost'}
                disabled={c === 'wholesale' && !can('sales.wholesale')}
                onClick={() => switchSources(c, ownerOverride)}
                className="capitalize"
              >
                {c}
              </Button>
            ))}
          </div>
        }
      />
      <QueryState isLoading={settings.isLoading} error={settings.error}>
        {!settings.data?.stateCode && (
          <Alert variant="destructive" className="mb-4">
            <AlertDescription>Set your business GST state code in Settings → Business profile before billing.</AlertDescription>
          </Alert>
        )}
        <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
          <div className="grid content-start gap-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Add items</CardTitle>
              </CardHeader>
              <CardContent>
                <ProductSearch channel={channel} ownerOverride={ownerOverride} lowStockVariantIds={lowStockVariantIds} onAdd={addItem} />
                {can('sales.alternative_source') && (
                  <label className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
                    <input type="checkbox" checked={ownerOverride} onChange={(e) => switchSources(channel, e.target.checked)} />
                    Owner override: allow {channel === 'retail' ? 'warehouse' : 'retail shop'} stock for this {channel} sale
                  </label>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Cart · <span className="capitalize">{channel}</span> prices
                </CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3">
                {lines.length === 0 ? (
                  <EmptyState title="Cart is empty" description="Search or scan a product to add it. Meter items are cut from a specific roll." />
                ) : (
                  lines.map((line) => (
                    <CartLineEditor
                      key={line.key}
                      line={line}
                      channel={channel}
                      allowedTypes={allowedTypes}
                      canNegotiate={can('sales.negotiate_price')}
                      evaluation={evaluation.lines.find((e) => e.key === line.key)}
                      lineTotal={(() => {
                        const l = invoice?.lines.find((x) => x.key === line.key)
                        return l ? paiseToRupees(l.lineTotalPaise) : null
                      })()}
                      onChange={(patch) => updateLine(line.key, patch)}
                      onRemove={() => setLines((prev) => prev.filter((l) => l.key !== line.key))}
                    />
                  ))
                )}
              </CardContent>
            </Card>
          </div>

          <div className="grid content-start gap-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Customer</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3">
                <CustomerPicker channel={channel} customer={customer} onSelect={selectCustomer} />
                {customer && (customerPrices.data?.length ?? 0) > 0 && can('sales.negotiate_price') && (
                  <Button size="sm" variant="outline" onClick={applyCustomerPrices}>
                    Apply {customer.name}'s agreed prices ({customerPrices.data?.length})
                  </Button>
                )}
                {!customer && (
                  <FormField label="Walk-in name (optional)" htmlFor="walkInName">
                    <Input id="walkInName" value={walkInName} onChange={(e) => setWalkInName(e.target.value)} placeholder="Walk-in customer" />
                  </FormField>
                )}
                <FormField
                  label="Place of supply (state code)"
                  htmlFor="placeOfSupply"
                  hint={`Default: ${customer?.stateCode ?? settings.data?.stateCode ?? '—'} · ${evaluation.supplyType === 'inter_state' ? 'IGST' : 'CGST + SGST'}`}
                >
                  <Input id="placeOfSupply" inputMode="numeric" maxLength={2} value={placeOfSupply} onChange={(e) => setPlaceOfSupply(e.target.value)} />
                </FormField>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Payment</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3">
                <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Payment method">
                  {TENDERS.map((t) => (
                    <button
                      key={t.value}
                      type="button"
                      role="radio"
                      aria-checked={tender === t.value}
                      onClick={() => setTender(t.value)}
                      className={cn('rounded-md border px-2 py-1.5 text-xs font-medium', tender === t.value ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted')}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
                {tender === 'cash' && (
                  <FormField label="Cash received" htmlFor="cashReceived" error={cashShort ? 'Less than the bill amount' : undefined}>
                    <Input id="cashReceived" inputMode="decimal" value={cashReceived} onChange={(e) => setCashReceived(e.target.value)} />
                  </FormField>
                )}
                {tender === 'cash' && cashReceived && !cashShort && invoice && (
                  <p className="text-sm">
                    Change to return: <strong>{formatCurrency(paiseToRupees(rupeesToPaise(cashReceived) - invoice.totals.grandTotalPaise))}</strong>
                  </p>
                )}
                {tender !== 'cash' && tender !== 'credit' && (
                  <>
                    <FormField label="Reference (UTR / txn / cheque no.)" htmlFor="paymentRef">
                      <Input id="paymentRef" value={paymentRef} onChange={(e) => setPaymentRef(e.target.value)} />
                    </FormField>
                    <Alert>
                      <Info />
                      <AlertDescription>
                        This payment is saved as <strong>pending verification</strong> and is not counted as paid until an accountant verifies
                        it against the bank/UPI statement.{' '}
                        {tender === 'upi' && 'UPI dynamic QR needs a payment-gateway integration (planned); none is connected yet.'}
                      </AlertDescription>
                    </Alert>
                  </>
                )}
                {tender === 'credit' && (
                  <p className={cn('text-sm', creditBlocked ? 'text-destructive' : 'text-muted-foreground')}>
                    {creditBlocked
                      ? 'Select a customer who is allowed credit.'
                      : `Due in ${customer?.creditDays ?? settings.data?.defaultCreditDays} days; overdue interest ${customer?.interestRatePercent ?? settings.data?.overdueInterestRatePercent}% p.a.`}
                  </p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Totals</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3">
                <FormField label="Bill discount (₹)" htmlFor="billDiscount">
                  <Input id="billDiscount" inputMode="decimal" value={billDiscount} onChange={(e) => setBillDiscount(e.target.value)} />
                </FormField>
                {invoice ? (
                  <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-sm">
                    <dt>Gross</dt>
                    <dd className="text-right tabular-nums">{formatCurrency(paiseToRupees(invoice.totals.grossPaise))}</dd>
                    <dt>Discounts</dt>
                    <dd className="text-right tabular-nums">− {formatCurrency(paiseToRupees(invoice.totals.discountPaise))}</dd>
                    <dt>Taxable</dt>
                    <dd className="text-right tabular-nums">{formatCurrency(paiseToRupees(invoice.totals.taxablePaise))}</dd>
                    {evaluation.supplyType === 'inter_state' ? (
                      <>
                        <dt>IGST</dt>
                        <dd className="text-right tabular-nums">{formatCurrency(paiseToRupees(invoice.totals.igstPaise))}</dd>
                      </>
                    ) : (
                      <>
                        <dt>CGST</dt>
                        <dd className="text-right tabular-nums">{formatCurrency(paiseToRupees(invoice.totals.cgstPaise))}</dd>
                        <dt>SGST</dt>
                        <dd className="text-right tabular-nums">{formatCurrency(paiseToRupees(invoice.totals.sgstPaise))}</dd>
                      </>
                    )}
                    <dt>Round off</dt>
                    <dd className="text-right tabular-nums">{formatCurrency(paiseToRupees(invoice.totals.roundOffPaise))}</dd>
                    <dt className="border-t pt-1 text-lg font-bold">Total</dt>
                    <dd className="border-t pt-1 text-right text-lg font-bold tabular-nums">{formatCurrency(grandTotal)}</dd>
                  </dl>
                ) : (
                  <p className="text-sm text-muted-foreground">{evaluation.errors[0] ?? 'Fix the highlighted cart lines to see totals.'}</p>
                )}
                <FormField label="Notes (printed)" htmlFor="notes">
                  <Textarea id="notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
                </FormField>
                <div className="flex gap-2">
                  <Button className="flex-1" disabled={!canSave} onClick={() => setPreviewOpen(true)}>
                    <ShoppingBag /> Preview & save
                  </Button>
                  <Button variant="ghost" onClick={reset} disabled={lines.length === 0}>
                    Clear
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </QueryState>

      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-5xl">
          <DialogHeader>
            <DialogTitle>Invoice preview</DialogTitle>
            <DialogDescription>
              Check the invoice. On save the server re-reads prices, recalculates every amount, assigns the invoice number and deducts stock
              atomically.
            </DialogDescription>
          </DialogHeader>
          {previewDetail && <InvoiceDocument invoice={previewDetail} settings={settings.data ?? null} mode="preview" devPreview={isPreview} />}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPreviewOpen(false)}>
              Back to cart
            </Button>
            <Button disabled={!canSave || save.isPending} onClick={() => save.mutate()}>
              {save.isPending ? 'Saving…' : `Save invoice · ${formatCurrency(grandTotal)}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </RequirePermission>
  )
}
