import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { useApi } from '@/data/api-context'
import { errorMessage } from '@/data/errors'
import type { CatalogItem, Customer, PaymentMethod, SaleChannel } from '@/data/models'
import { paiseToRupees, rupeesToPaise } from '@/domain/money'
import { useAuth } from '@/features/auth/use-auth'

import { allowedLocationTypes, evaluateCart, newBillKey, toSaleDraft, type CartLine, type PosContext } from './pos-logic'
import { previewToInvoiceDetail } from './pos-preview'

export type Tender = PaymentMethod | 'credit'

let keySeq = 0

/**
 * State and actions for ONE bill in either POS. Retail and wholesale screens use
 * separate instances (separate routes), so a bill never switches channel midway.
 * The database re-prices and re-computes everything on save; this only previews.
 */
export function usePosSession(channel: SaleChannel) {
  const api = useApi()
  const { can, profile } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const [lines, setLines] = useState<CartLine[]>([])
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [walkInName, setWalkInName] = useState('')
  const [placeOfSupply, setPlaceOfSupply] = useState('')
  const [billDiscount, setBillDiscount] = useState('')
  const [tender, setTender] = useState<Tender>('cash')
  const [cashReceived, setCashReceived] = useState('')
  /** Wholesale part payment: amount paid now (blank = full amount). The rest becomes credit. */
  const [amountPaidNow, setAmountPaidNow] = useState('')
  const [paymentRef, setPaymentRef] = useState('')
  const [notes, setNotes] = useState('')
  const [previewOpen, setPreviewOpen] = useState(false)
  /** Owner-only: explicitly sell from the other channel's stock (also enforced in the database). */
  const [ownerOverride, setOwnerOverride] = useState(false)
  /** Wholesale: preferred warehouse for new lines. */
  const [preferredLocationId, setPreferredLocationId] = useState<string | null>(null)
  /** Idempotency: the same bill content always reuses the same key; a changed bill gets a new one. */
  const billKey = useRef<{ fingerprint: string; key: string; paymentAttemptedFor: string | null } | null>(null)

  const allowedTypes = useMemo(() => allowedLocationTypes(channel, ownerOverride), [channel, ownerOverride])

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

  const pricesIncludeTax = channel === 'retail' ? (settings.data?.retailPricesIncludeTax ?? true) : (settings.data?.wholesalePricesIncludeTax ?? false)
  const ctx: PosContext = useMemo(
    () => ({
      channel,
      sellerStateCode: settings.data?.stateCode ?? null,
      sellerGstin: settings.data?.gstin ?? null,
      placeOfSupplyStateCode: placeOfSupply.trim() || null,
      customer: customer ? { gstin: customer.gstin, stateCode: customer.stateCode } : null,
      pricesIncludeTax,
      roundOffToRupee: settings.data?.roundOffInvoiceTotal ?? true,
      billDiscount,
      bulkRules: (bulkRules.data ?? []).filter((r) => r.isActive),
      roleDiscountLimitPercent: limits.data?.find((l) => l.role === profile?.role)?.maxDiscountPercent ?? null,
      canNegotiate: can('sales.negotiate_price'),
      canApproveBelowMinimum: can('sales.approve_below_minimum'),
    }),
    [channel, settings.data, placeOfSupply, customer, pricesIncludeTax, billDiscount, bulkRules.data, limits.data, profile?.role, can],
  )
  const evaluation = useMemo(() => evaluateCart(lines, ctx), [lines, ctx])
  const invoice = evaluation.invoice
  const grandTotal = invoice ? paiseToRupees(invoice.totals.grandTotalPaise) : 0

  const addItem = useCallback(
    (item: CatalogItem) => {
      setLines((prev) => {
        // Scanning the same piece item again increases its quantity instead of adding a new line.
        const same = item.uom === 'piece' ? prev.find((l) => l.item.variantId === item.variantId) : undefined
        if (same && /^\d+$/.test(same.quantity)) {
          return prev.map((l) => (l === same ? { ...l, quantity: String(Number(l.quantity) + 1) } : l))
        }
        const agreed = can('sales.negotiate_price') ? customerPrices.data?.find((p) => p.variantId === item.variantId)?.price : undefined
        return [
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
        ]
      })
    },
    [can, customerPrices.data],
  )

  const updateLine = useCallback((key: string, patch: Partial<CartLine>) => {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  }, [])
  const removeLine = useCallback((key: string) => setLines((prev) => prev.filter((l) => l.key !== key)), [])

  /** Changing allowed sources clears selected rolls/locations so lines re-pick from permitted stock. */
  const clearSources = () => setLines((prev) => prev.map((l) => ({ ...l, rollId: null, rollCode: null, warehouseId: null, available: null })))
  const setOverride = (value: boolean) => {
    setOwnerOverride(value)
    clearSources()
  }
  const choosePreferredLocation = (id: string | null) => {
    setPreferredLocationId(id)
    clearSources()
  }

  const selectCustomer = (c: Customer | null) => {
    setCustomer(c)
    setPlaceOfSupply('')
    if (!c) setLines((prev) => prev.map((l) => (l.customerPriceApplied ? { ...l, negotiatedPrice: '', customerPriceApplied: false } : l)))
    if (c && tender === 'credit' && !c.creditAllowed) setTender('cash')
  }
  const applyCustomerPrices = () => {
    if (!can('sales.negotiate_price')) return
    setLines((prev) =>
      prev.map((l) => {
        if (l.negotiatedPrice && !l.customerPriceApplied) return l
        const p = customerPrices.data?.find((x) => x.variantId === l.item.variantId)?.price ?? null
        return p === null
          ? { ...l, negotiatedPrice: l.customerPriceApplied ? '' : l.negotiatedPrice, customerPriceApplied: false }
          : { ...l, negotiatedPrice: String(p), customerPriceApplied: true }
      }),
    )
  }

  // Payment ------------------------------------------------------------------
  const paidNowPaise = (() => {
    if (tender === 'credit') return 0
    if (channel !== 'wholesale' || amountPaidNow.trim() === '') return invoice?.totals.grandTotalPaise ?? 0
    return /^\d+(\.\d{1,2})?$/.test(amountPaidNow.trim()) ? rupeesToPaise(amountPaidNow.trim()) : NaN
  })()
  const grandPaise = invoice?.totals.grandTotalPaise ?? 0
  const balanceDuePaise = Number.isNaN(paidNowPaise) ? grandPaise : Math.max(grandPaise - paidNowPaise, 0)
  const isCreditSale = tender === 'credit' || balanceDuePaise > 0
  const paymentErrors: string[] = []
  if (Number.isNaN(paidNowPaise)) paymentErrors.push('Amount paid must be a positive amount with up to 2 decimals.')
  else if (paidNowPaise > grandPaise && invoice) paymentErrors.push('Amount paid cannot exceed the invoice total.')
  if (isCreditSale && invoice) {
    if (!customer) paymentErrors.push('Select a customer to sell on credit.')
    else if (!customer.creditAllowed) paymentErrors.push(`${customer.name} is not allowed credit — collect the full amount.`)
  }
  const cashShort = tender === 'cash' && channel === 'retail' && cashReceived.trim() !== '' && Number(cashReceived) < grandTotal
  const changeDuePaise = tender === 'cash' && cashReceived.trim() && !cashShort && invoice ? rupeesToPaise(cashReceived) - grandPaise : null

  const canSave = evaluation.canSubmit && paymentErrors.length === 0 && (channel === 'retail' || can('sales.wholesale'))

  const reset = () => {
    setLines([])
    setCustomer(null)
    setWalkInName('')
    setPlaceOfSupply('')
    setBillDiscount('')
    setTender('cash')
    setCashReceived('')
    setAmountPaidNow('')
    setPaymentRef('')
    setNotes('')
    billKey.current = null
  }

  const save = useMutation({
    mutationFn: async () => {
      const draft = toSaleDraft(lines, ctx, { customerId: customer?.id ?? null, customerName: customer ? null : walkInName }, isCreditSale, notes, evaluation)
      const fingerprint = JSON.stringify(draft)
      if (billKey.current?.fingerprint !== fingerprint) billKey.current = { fingerprint, key: newBillKey(), paymentAttemptedFor: null }
      const invoiceId = await api.sales.createInvoice({ ...draft, clientRequestId: billKey.current.key })

      let paymentNote: string | null = null
      if (tender !== 'credit' && paidNowPaise > 0 && billKey.current.paymentAttemptedFor !== invoiceId) {
        billKey.current.paymentAttemptedFor = invoiceId // never auto-record a payment twice for the same invoice
        try {
          // The amount is checked against the SERVER-computed invoice, not the client preview.
          const saved = await api.sales.getInvoice(invoiceId)
          const amount = Math.min(paiseToRupees(paidNowPaise), saved.grandTotal)
          await api.payments.record({ method: tender, amount, invoiceId, customerId: customer?.id ?? null, reference: paymentRef || null })
          paymentNote = tender === 'cash' ? 'Cash received and recorded.' : `${tender.toUpperCase()} payment recorded as PENDING VERIFICATION.`
          if (isCreditSale) paymentNote += ` Balance ${(saved.grandTotal - amount).toFixed(2)} is on credit.`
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
    invoice && settings.data && evaluation.supplyType && evaluation.treatment.placeOfSupplyStateCode
      ? previewToInvoiceDetail({
          result: invoice,
          settings: settings.data,
          channel,
          supplyType: evaluation.supplyType,
          placeOfSupplyStateCode: evaluation.treatment.placeOfSupplyStateCode,
          treatment: evaluation.treatment,
          customer,
          walkInName,
          isCreditSale,
          notes,
        })
      : null

  return {
    channel,
    settings,
    lines,
    addItem,
    updateLine,
    removeLine,
    customer,
    selectCustomer,
    customerPrices,
    applyCustomerPrices,
    walkInName,
    setWalkInName,
    placeOfSupply,
    setPlaceOfSupply,
    billDiscount,
    setBillDiscount,
    tender,
    setTender,
    cashReceived,
    setCashReceived,
    cashShort,
    changeDuePaise,
    amountPaidNow,
    setAmountPaidNow,
    paidNowPaise: Number.isNaN(paidNowPaise) ? 0 : paidNowPaise,
    balanceDuePaise,
    isCreditSale,
    paymentErrors,
    paymentRef,
    setPaymentRef,
    notes,
    setNotes,
    ownerOverride,
    setOverride,
    preferredLocationId,
    choosePreferredLocation,
    allowedTypes,
    lowStockVariantIds,
    pricesIncludeTax,
    evaluation,
    invoice,
    grandTotal,
    canSave,
    reset,
    save,
    previewOpen,
    setPreviewOpen,
    previewDetail,
  }
}

export type PosSession = ReturnType<typeof usePosSession>
