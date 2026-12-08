import { useMutation, useQuery } from '@tanstack/react-query'
import { CheckCircle2, Clock } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { FormField } from '@/components/common/FormField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { useApi } from '@/data/api-context'
import { errorMessage } from '@/data/errors'
import type { PaymentMethod } from '@/data/models'
import { paiseToRupees } from '@/domain/money'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { formatCurrency, formatDate } from '@/lib/format'

import { isOpenInvoice, parseRupeesInput, previewPaymentAllocation } from './credit-calc'
import { PAYMENT_METHOD_LABELS } from './labels'
import { keys, useInvalidateCreditData } from './queries'
import { NativeSelect } from './shared'

const METHODS: PaymentMethod[] = ['cash', 'upi', 'bank_transfer', 'cheque', 'card']

export function RecordReceiptDialog({
  open,
  onOpenChange,
  customerId,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Pre-selected (and fixed) customer, e.g. from the customer page. */
  customerId?: string
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Record receipt</DialogTitle>
          <DialogDescription>Money received from a customer against their dues.</DialogDescription>
        </DialogHeader>
        {open && <ReceiptForm fixedCustomerId={customerId} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function ReceiptForm({ fixedCustomerId, onDone }: { fixedCustomerId?: string; onDone: () => void }) {
  const api = useApi()
  const invalidate = useInvalidateCreditData()
  const [search, setSearch] = useState('')
  const [customerId, setCustomerId] = useState(fixedCustomerId ?? '')
  const [invoiceId, setInvoiceId] = useState('')
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [amount, setAmount] = useState('')
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const debounced = useDebouncedValue(search.trim(), 250)

  const fixedCustomer = useQuery({
    queryKey: keys.customer(fixedCustomerId ?? ''),
    queryFn: () => api.customers.get(fixedCustomerId!),
    enabled: !!fixedCustomerId,
  })
  const customers = useQuery({
    queryKey: keys.customers(debounced, false),
    queryFn: () => api.customers.list(debounced, false),
    enabled: !fixedCustomerId,
    placeholderData: (prev) => prev,
  })
  const invoices = useQuery({
    queryKey: keys.customerInvoices(customerId),
    queryFn: () => api.sales.listInvoices({ customerId }),
    enabled: !!customerId,
  })
  const openInvoices = useMemo(() => (invoices.data ?? []).filter(isOpenInvoice), [invoices.data])

  const amountPaise = parseRupeesInput(amount)
  const amountError = !amount.trim() ? 'Amount is required' : amountPaise === null || amountPaise <= 0 ? 'Enter an amount > 0 with at most 2 decimals' : null
  const customerError = customerId ? null : 'Choose a customer'
  const preview = useMemo(
    () => (amountPaise && amountPaise > 0 ? previewPaymentAllocation(amountPaise, openInvoices, invoiceId || null) : null),
    [amountPaise, openInvoices, invoiceId],
  )
  const isCash = method === 'cash'

  const record = useMutation({
    mutationFn: () =>
      api.payments.record({
        method,
        amount: paiseToRupees(amountPaise!),
        customerId,
        invoiceId: invoiceId || null,
        reference,
        notes,
      }),
    onSuccess: async () => {
      if (isCash) toast.success('Cash receipt recorded and credited to the customer')
      else toast.info(`${PAYMENT_METHOD_LABELS[method]} receipt recorded — pending verification, not yet credited`)
      await invalidate()
      onDone()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setSubmitted(true)
    if (amountError || customerError) return
    record.mutate()
  }

  const customerOptions = customers.data ?? []
  const selectedInList = customerOptions.some((c) => c.id === customerId)

  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      {fixedCustomerId ? (
        <FormField label="Customer">
          <p className="text-sm font-medium">{fixedCustomer.data?.name ?? '…'}</p>
        </FormField>
      ) : (
        <FormField label="Customer *" htmlFor="receiptCustomer" error={submitted ? (customerError ?? undefined) : undefined}>
          <Input aria-label="Search customer" placeholder="Search name, phone or GSTIN" value={search} onChange={(e) => setSearch(e.target.value)} />
          <NativeSelect
            id="receiptCustomer"
            value={customerId}
            aria-invalid={submitted && !!customerError}
            onChange={(e) => {
              setCustomerId(e.target.value)
              setInvoiceId('')
            }}
          >
            <option value="">{customers.isLoading ? 'Loading…' : `Select customer (${customerOptions.length} found)`}</option>
            {!selectedInList && customerId && <option value={customerId}>(selected customer)</option>}
            {customerOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.businessName ? ` — ${c.businessName}` : ''}
                {c.phone ? ` · ${c.phone}` : ''}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      )}

      <FormField label="Against invoice (optional)" htmlFor="receiptInvoice" hint="Leave blank to settle the oldest dues first.">
        <NativeSelect id="receiptInvoice" value={invoiceId} disabled={!customerId} onChange={(e) => setInvoiceId(e.target.value)}>
          <option value="">{openInvoices.length ? 'Auto — oldest due first' : 'No open invoices'}</option>
          {openInvoices.map((i) => (
            <option key={i.id} value={i.id}>
              {i.invoiceNumber} · {formatDate(i.invoiceDate)} · outstanding {formatCurrency(i.outstanding)}
            </option>
          ))}
        </NativeSelect>
      </FormField>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Method *" htmlFor="receiptMethod">
          <NativeSelect id="receiptMethod" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
            {METHODS.map((m) => (
              <option key={m} value={m}>
                {PAYMENT_METHOD_LABELS[m]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label="Amount (₹) *" htmlFor="receiptAmount" error={submitted ? (amountError ?? undefined) : undefined}>
          <Input
            id="receiptAmount"
            inputMode="decimal"
            autoComplete="off"
            aria-invalid={submitted && !!amountError}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </FormField>
      </div>

      <FormField
        label="Reference"
        htmlFor="receiptReference"
        hint={isCash ? 'Optional (receipt book number etc.)' : 'UTR / transaction ID / cheque number — needed later to verify against the bank.'}
      >
        <Input id="receiptReference" value={reference} onChange={(e) => setReference(e.target.value)} />
      </FormField>
      <FormField label="Notes" htmlFor="receiptNotes">
        <Textarea id="receiptNotes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </FormField>

      {isCash ? (
        <Alert>
          <CheckCircle2 />
          <AlertTitle>Cash — confirmed immediately</AlertTitle>
          <AlertDescription>You are attesting that this cash is in hand. It is credited to the customer as soon as you save.</AlertDescription>
        </Alert>
      ) : (
        <Alert className="border-amber-500/50 text-amber-900 dark:text-amber-200">
          <Clock />
          <AlertTitle>Pending verification — will be credited to the customer only after verification</AlertTitle>
          <AlertDescription>
            {PAYMENT_METHOD_LABELS[method]} receipts are saved as pending. An accountant or owner must match it with the bank statement /
            cleared cheque / card settlement before it counts as paid.
          </AlertDescription>
        </Alert>
      )}

      {preview && customerId && (
        <div className="grid gap-2">
          <p className="text-sm font-medium">
            Allocation preview {isCash ? '(applied on save)' : '(applied only after verification)'}
          </p>
          {preview.lines.length === 0 ? (
            <p className="text-sm text-muted-foreground">No open invoices — the full amount will be kept on account as an advance.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Invoice</TableHead>
                  <TableHead className="text-right">Outstanding</TableHead>
                  <TableHead className="text-right">Applied</TableHead>
                  <TableHead className="text-right">After</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {preview.lines.map((l) => (
                  <TableRow key={l.invoiceId}>
                    <TableCell>{l.invoiceNumber}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCurrency(paiseToRupees(l.outstandingBeforePaise))}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCurrency(paiseToRupees(l.amountPaise))}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCurrency(paiseToRupees(l.outstandingAfterPaise))}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {preview.unallocatedPaise > 0 && preview.lines.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {formatCurrency(paiseToRupees(preview.unallocatedPaise))} exceeds the open dues and stays on account as an advance.
            </p>
          )}
          <p className="text-xs text-muted-foreground">Preview only; the server performs the allocation.</p>
        </div>
      )}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={record.isPending}>
          {record.isPending ? 'Saving…' : isCash ? 'Record cash receipt' : 'Record as pending'}
        </Button>
      </DialogFooter>
    </form>
  )
}
