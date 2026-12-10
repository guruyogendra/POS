import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Banknote, Copy, Hourglass, QrCode as QrIcon, RefreshCw, XCircle } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import { QrCode } from '@/components/common/QrCode'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { useApi } from '@/data/api-context'
import { errorMessage } from '@/data/errors'
import type { InvoiceDetail, Payment, PaymentRequest } from '@/data/models'
import { evaluateCashTender, parseRupeeInput, quickCashOptions } from '@/domain/cash'
import { paiseToRupees, rupeesToPaise } from '@/domain/money'
import { formatCurrency } from '@/lib/format'
import { cn } from '@/lib/utils'

import { newBillKey } from './pos-logic'

type Method = 'cash' | 'upi'

const money = (paise: number) => formatCurrency(paiseToRupees(paise))
const parseOrError = (value: string): { paise: number | null; error: string | null } => {
  try {
    return { paise: parseRupeeInput(value), error: null }
  } catch (e) {
    return { paise: null, error: (e as Error).message }
  }
}

/**
 * Takes payment for an issued invoice: cash (with change) or a dynamic UPI QR.
 * Every amount is checked again by the database. A UPI QR only requests payment —
 * the payment stays PENDING until it is verified against the bank UTR.
 */
export function CollectPaymentPanel({
  invoice,
  payments,
  initialMethod = 'cash',
  onPaid,
}: {
  invoice: InvoiceDetail
  payments: Payment[]
  initialMethod?: Method
  onPaid?: () => void
}) {
  const api = useApi()
  const queryClient = useQueryClient()
  const [method, setMethod] = useState<Method>(initialMethod)
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api.settings.get() })
  const balance = useQuery({ queryKey: ['invoices', 'balance', invoice.id], queryFn: () => api.sales.getBalance(invoice.id) })

  const pendingPaise = payments.filter((p) => p.status === 'pending_verification').reduce((s, p) => s + rupeesToPaise(p.amount), 0)
  const outstandingPaise = balance.data ? rupeesToPaise(balance.data.outstanding) : null
  const duePaise = outstandingPaise === null ? null : Math.max(outstandingPaise - pendingPaise, 0)

  const refresh = async () => {
    await Promise.all(['payments', 'invoices', 'dashboard', 'credit', 'customers'].map((k) => queryClient.invalidateQueries({ queryKey: [k] })))
  }

  if (invoice.status !== 'issued' || duePaise === null) return null
  return (
    <Card className="mb-4 print:hidden" data-testid="collect-payment">
      <CardHeader className="pb-3">
        <CardTitle className="flex flex-wrap items-baseline justify-between gap-2 text-base">
          <span>Collect payment</span>
          <span className="text-2xl font-bold tabular-nums" data-testid="amount-due">
            {duePaise > 0 ? `Due now ${money(duePaise)}` : 'Nothing due now'}
          </span>
        </CardTitle>
        <CardDescription>
          Invoice total {formatCurrency(invoice.grandTotal)} · verified paid {formatCurrency(balance.data?.amountPaid ?? 0)}
          {pendingPaise > 0 && <> · <strong className="text-amber-700">{money(pendingPaise)} awaiting verification (not counted as paid)</strong></>}
        </CardDescription>
      </CardHeader>
      {pendingPaise > 0 && (
        <CardContent className="pb-0">
          <Alert data-testid="payment-pending">
            <Hourglass />
            <AlertDescription>
              {money(pendingPaise)} is recorded as <strong>pending verification</strong> and is not counted as paid. The owner, manager or accountant
              verifies it with the bank UTR under Payments; until then this invoice is not paid.
            </AlertDescription>
          </Alert>
        </CardContent>
      )}
      {duePaise > 0 && (
        <CardContent className="grid gap-4">
          <div className="inline-flex w-fit rounded-md border p-0.5" role="tablist" aria-label="Payment method">
            {(['cash', 'upi'] as const).map((m) => (
              <Button key={m} role="tab" aria-selected={method === m} size="sm" variant={method === m ? 'default' : 'ghost'} onClick={() => setMethod(m)}>
                {m === 'cash' ? <><Banknote /> Cash</> : <><QrIcon /> UPI QR</>}
              </Button>
            ))}
          </div>
          {method === 'cash' ? (
            <CashForm invoiceId={invoice.id} duePaise={duePaise} onDone={async () => { await refresh(); onPaid?.() }} />
          ) : !settings.data?.upiEnabled ? (
            <Alert>
              <AlertDescription>UPI QR payments are not set up. The owner can enter the UPI ID under Settings → UPI payments.</AlertDescription>
            </Alert>
          ) : (
            <UpiForm invoiceId={invoice.id} autoStart={initialMethod === 'upi'} onDone={refresh} />
          )}
        </CardContent>
      )}
    </Card>
  )
}

function CashForm({ invoiceId, duePaise, onDone }: { invoiceId: string; duePaise: number; onDone: () => Promise<void> }) {
  const api = useApi()
  const [amountText, setAmountText] = useState(paiseToRupees(duePaise).toFixed(2))
  const [tenderedText, setTenderedText] = useState('')
  const attempt = useRef<{ fingerprint: string; key: string } | null>(null)

  const amount = parseOrError(amountText)
  const tendered = parseOrError(tenderedText)
  const amountPaise = amount.paise
  const errors: string[] = []
  if (amount.error) errors.push(amount.error)
  else if (!amountPaise) errors.push('Enter the amount being paid')
  else if (amountPaise > duePaise) errors.push(`Amount cannot be more than the ${money(duePaise)} due`)
  if (tendered.error) errors.push(tendered.error)
  const tenderPaise = tendered.paise ?? amountPaise ?? 0
  const result = amountPaise && !amount.error ? evaluateCashTender(amountPaise, tenderPaise) : null
  if (result && !result.isFullPayment) errors.push(`Cash received is ${money(result.shortPaise)} short`)
  const remainingAfter = amountPaise && amountPaise < duePaise ? duePaise - amountPaise : 0

  const pay = useMutation({
    mutationFn: () => {
      const fingerprint = `${invoiceId}|${amountPaise}|${tenderPaise}`
      if (attempt.current?.fingerprint !== fingerprint) attempt.current = { fingerprint, key: newBillKey() }
      return api.payments.recordCash({
        invoiceId,
        amount: paiseToRupees(amountPaise!),
        cashTendered: paiseToRupees(tenderPaise),
        clientRequestId: attempt.current.key,
      })
    },
    onSuccess: async () => {
      toast.success('Cash payment recorded', { description: result && result.changePaise > 0 ? `Give change: ${money(result.changePaise)}` : undefined })
      attempt.current = null
      setTenderedText('')
      await onDone()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  return (
    <div className="grid gap-3" data-testid="cash-form">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm">
          Amount being paid in cash
          <Input aria-label="Cash amount to apply" inputMode="decimal" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
        </label>
        <label className="grid gap-1 text-sm">
          Cash received from customer
          <Input aria-label="Cash received" inputMode="decimal" placeholder={amountPaise ? paiseToRupees(amountPaise).toFixed(2) : ''} value={tenderedText} onChange={(e) => setTenderedText(e.target.value)} />
        </label>
      </div>
      {amountPaise && !amount.error && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick cash amounts">
          {quickCashOptions(amountPaise).map((p, i) => (
            <Button key={p} type="button" size="sm" variant="outline" onClick={() => setTenderedText(paiseToRupees(p).toFixed(2))}>
              {i === 0 ? `Exact ${money(p)}` : money(p)}
            </Button>
          ))}
        </div>
      )}
      {result && (
        <dl className="grid grid-cols-[1fr_auto] gap-y-1 rounded-md bg-muted/50 p-3 text-sm tabular-nums" aria-label="Cash summary">
          <dt>Amount payable</dt>
          <dd className="text-right">{money(result.appliedPaise === amountPaise ? amountPaise : amountPaise ?? 0)}</dd>
          <dt>Cash received</dt>
          <dd className="text-right">{money(tenderPaise)}</dd>
          <dt className="text-base font-semibold">Change to return</dt>
          <dd className="text-right text-xl font-bold" data-testid="change-due">{money(result.changePaise)}</dd>
          {remainingAfter > 0 && (
            <>
              <dt className="text-amber-700">Still due after this payment</dt>
              <dd className="text-right text-amber-700">{money(remainingAfter)}</dd>
            </>
          )}
        </dl>
      )}
      {errors.map((e) => (
        <p key={e} className="text-sm text-destructive">{e}</p>
      ))}
      <Button className="h-11 justify-self-start" disabled={errors.length > 0 || pay.isPending} onClick={() => pay.mutate()} data-testid="confirm-cash">
        {pay.isPending ? 'Recording…' : `Confirm cash received${amountPaise ? ` · ${money(amountPaise)}` : ''}`}
      </Button>
    </div>
  )
}

function UpiForm({ invoiceId, autoStart, onDone }: { invoiceId: string; autoStart: boolean; onDone: () => Promise<void> }) {
  const api = useApi()
  const queryClient = useQueryClient()
  const requests = useQuery({ queryKey: ['payments', 'requests', invoiceId], queryFn: () => api.payments.listRequests(invoiceId) })
  const active = useMemo(() => requests.data?.find((r) => r.status === 'active') ?? null, [requests.data])
  const [utr, setUtr] = useState('')
  const [recorded, setRecorded] = useState<PaymentRequest | null>(null)
  const started = useRef(false)

  const reload = () => queryClient.invalidateQueries({ queryKey: ['payments', 'requests', invoiceId] })
  const create = useMutation({
    mutationFn: (replace: boolean) => api.payments.createUpiRequest(invoiceId, replace),
    onSuccess: reload,
    onError: (e) => toast.error(errorMessage(e)),
  })
  const cancel = useMutation({
    mutationFn: (id: string) => api.payments.cancelUpiRequest(id),
    onSuccess: reload,
    onError: (e) => toast.error(errorMessage(e)),
  })
  const claim = useMutation({
    mutationFn: (req: PaymentRequest) => api.payments.recordUpiClaim(req.id, utr.trim() || null).then(() => req),
    onSuccess: async (req) => {
      setRecorded(req)
      setUtr('')
      toast.success('UPI payment recorded as PENDING VERIFICATION')
      await Promise.all([reload(), onDone()])
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  // Opening the UPI tab from the POS shows the QR straight away (reusing a still-valid one).
  useEffect(() => {
    if (autoStart && !started.current && requests.isSuccess && !active) {
      started.current = true
      create.mutate(false)
    }
  }, [autoStart, requests.isSuccess, active, create])

  const utrValid = !utr.trim() || /^[A-Za-z0-9]{12,35}$/.test(utr.trim())

  if (recorded && !active) {
    return (
      <Alert data-testid="upi-pending">
        <Hourglass />
        <AlertDescription>
          UPI payment of {formatCurrency(recorded.amount)} (QR ref {recorded.transactionRef}) is recorded as <strong>pending verification</strong>. The invoice
          is not marked paid until the owner, manager or accountant verifies the UTR against the bank statement (Payments).
        </AlertDescription>
      </Alert>
    )
  }
  if (!active) {
    return (
      <Button className="h-11 justify-self-start" disabled={create.isPending || requests.isLoading} onClick={() => create.mutate(false)} data-testid="show-upi-qr">
        <QrIcon /> {create.isPending ? 'Creating QR…' : 'Show UPI QR for the amount due'}
      </Button>
    )
  }
  return (
    <div className="grid gap-4 md:grid-cols-[auto_1fr]" data-testid="upi-qr-panel">
      <div className="grid justify-items-center gap-1 rounded-lg border bg-white p-3 text-black">
        <QrCode value={active.upiUri} size={260} label={`UPI QR for ${formatCurrency(active.amount)}`} />
        <p className="text-2xl font-bold tabular-nums" data-testid="upi-amount">{formatCurrency(active.amount)}</p>
        <p className="text-xs">Scan with any UPI app</p>
      </div>
      <div className="grid content-start gap-3 text-sm">
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          <dt className="text-muted-foreground">Pay to</dt>
          <dd className="flex flex-wrap items-center gap-1">
            <span className="font-medium">{active.payeeName}</span>
            <span className="font-mono">{active.payeeVpa}</span>
            <Button size="sm" variant="ghost" className="h-6 px-1.5" onClick={() => void navigator.clipboard?.writeText(active.payeeVpa).then(() => toast.success('UPI ID copied'))}>
              <Copy /> Copy
            </Button>
          </dd>
          <dt className="text-muted-foreground">Amount</dt>
          <dd className="font-semibold tabular-nums">{formatCurrency(active.amount)} (exact, INR)</dd>
          <dt className="text-muted-foreground">Reference</dt>
          <dd>{active.note} · QR ref <span className="font-mono" data-testid="upi-ref">{active.transactionRef}</span></dd>
        </dl>
        <p className={cn('flex items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-2 py-1.5 text-amber-900')}>
          <Hourglass className="size-4" aria-hidden /> Waiting for payment. The QR does not confirm payment — check the customer's app or your bank before
          recording it.
        </p>
        <label className="grid gap-1">
          UTR / UPI reference from the customer's app (optional, 12–35 letters or digits)
          <Input aria-label="UTR" value={utr} onChange={(e) => setUtr(e.target.value.trim())} autoComplete="off" />
        </label>
        {!utrValid && <p className="text-xs text-destructive">UTR must be 12–35 letters or digits.</p>}
        <div className="flex flex-wrap gap-2">
          <Button disabled={!utrValid || claim.isPending} onClick={() => claim.mutate(active)} data-testid="record-upi">
            {claim.isPending ? 'Recording…' : 'Customer has paid — record for verification'}
          </Button>
          <Button variant="outline" disabled={create.isPending} onClick={() => create.mutate(true)} title="Creates a new QR with a new reference; the old QR stops being valid">
            <RefreshCw /> New QR
          </Button>
          <Button variant="ghost" disabled={cancel.isPending} onClick={() => cancel.mutate(active.id)}>
            <XCircle /> Cancel QR
          </Button>
        </div>
      </div>
    </div>
  )
}
