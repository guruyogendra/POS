import { useMutation } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { FormField } from '@/components/common/FormField'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useApi } from '@/data/api-context'
import { errorMessage } from '@/data/errors'
import type { Payment, PaymentEvidence } from '@/data/models'
import { formatCurrency, formatDate } from '@/lib/format'

import { MANUAL_EVIDENCE, PAYMENT_EVIDENCE_LABELS, PAYMENT_METHOD_LABELS, suggestedEvidence } from './labels'
import { useInvalidateCreditData } from './queries'
import { NativeSelect } from './shared'

function PaymentSummary({ payment }: { payment: Payment }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-lg border bg-muted/40 p-3 text-sm">
      <dt className="text-muted-foreground">Customer</dt>
      <dd>{payment.customerName ?? '—'}</dd>
      <dt className="text-muted-foreground">Amount</dt>
      <dd className="font-medium tabular-nums">{formatCurrency(payment.amount)}</dd>
      <dt className="text-muted-foreground">Method</dt>
      <dd>{PAYMENT_METHOD_LABELS[payment.method]}</dd>
      <dt className="text-muted-foreground">Date</dt>
      <dd>{formatDate(payment.paymentDate)}</dd>
      <dt className="text-muted-foreground">Reference given</dt>
      <dd>{payment.reference ?? '—'}</dd>
      {payment.invoiceNumber && (
        <>
          <dt className="text-muted-foreground">Invoice</dt>
          <dd>{payment.invoiceNumber}</dd>
        </>
      )}
      {payment.upiTransactionRef && (
        <>
          <dt className="text-muted-foreground">UPI QR reference</dt>
          <dd className="font-mono">{payment.upiTransactionRef}</dd>
        </>
      )}
    </dl>
  )
}

export function VerifyPaymentDialog({ payment, onOpenChange }: { payment: Payment | null; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={!!payment} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Verify payment</DialogTitle>
          <DialogDescription>
            Confirm only after you have seen the money in the bank statement, the cheque has cleared, or it appears in the card settlement
            report. Once verified it is credited to the customer and allocated to their oldest dues.
          </DialogDescription>
        </DialogHeader>
        {payment && <VerifyForm key={payment.id} payment={payment} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function VerifyForm({ payment, onDone }: { payment: Payment; onDone: () => void }) {
  const api = useApi()
  const invalidate = useInvalidateCreditData()
  const [evidence, setEvidence] = useState<PaymentEvidence>(suggestedEvidence(payment.method))
  // A UTR the cashier noted is only a lead: it must still be matched against the bank statement.
  const [reference, setReference] = useState(payment.method === 'upi' ? (payment.reference ?? '') : '')
  const [submitted, setSubmitted] = useState(false)
  const referenceError = !reference.trim()
    ? payment.method === 'upi'
      ? 'Enter the UPI UTR / RRN shown on the bank statement'
      : 'Enter the UTR / bank reference / cheque number you matched'
    : payment.method === 'upi' && !/^[A-Za-z0-9]{12,35}$/.test(reference.trim())
      ? 'A UPI UTR / RRN is 12–35 letters or digits (a screenshot alone is not proof)'
      : null

  const verify = useMutation({
    mutationFn: () => api.payments.verify(payment.id, evidence, reference.trim()),
    onSuccess: async () => {
      toast.success(`Payment of ${formatCurrency(payment.amount)} verified and credited`)
      await invalidate()
      onDone()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setSubmitted(true)
    if (!referenceError) verify.mutate()
  }

  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      <PaymentSummary payment={payment} />
      <FormField label="Evidence *" htmlFor="verifyEvidence">
        <NativeSelect id="verifyEvidence" value={evidence} onChange={(e) => setEvidence(e.target.value as PaymentEvidence)}>
          {MANUAL_EVIDENCE.map((ev) => (
            <option key={ev} value={ev}>
              {PAYMENT_EVIDENCE_LABELS[ev]}
            </option>
          ))}
        </NativeSelect>
      </FormField>
      <FormField
        label="Evidence reference (UTR / cheque no.) *"
        htmlFor="verifyReference"
        error={submitted ? (referenceError ?? undefined) : undefined}
        hint="As it appears on the bank statement / settlement report."
      >
        <Input id="verifyReference" autoComplete="off" aria-invalid={submitted && !!referenceError} value={reference} onChange={(e) => setReference(e.target.value)} />
      </FormField>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={verify.isPending}>
          {verify.isPending ? 'Verifying…' : 'Confirm verified'}
        </Button>
      </DialogFooter>
    </form>
  )
}

export function RejectPaymentDialog({ payment, onOpenChange }: { payment: Payment | null; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={!!payment} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Reject payment</DialogTitle>
          <DialogDescription>Use this when the money never arrived (e.g. no matching bank credit, cheque bounced). It will not be credited.</DialogDescription>
        </DialogHeader>
        {payment && <RejectForm key={payment.id} payment={payment} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function RejectForm({ payment, onDone }: { payment: Payment; onDone: () => void }) {
  const api = useApi()
  const invalidate = useInvalidateCreditData()
  const [reason, setReason] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const reasonError = reason.trim() ? null : 'A reason is required'

  const reject = useMutation({
    mutationFn: () => api.payments.reject(payment.id, reason.trim()),
    onSuccess: async () => {
      toast.success('Payment rejected')
      await invalidate()
      onDone()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        setSubmitted(true)
        if (!reasonError) reject.mutate()
      }}
      className="grid gap-4"
      noValidate
    >
      <PaymentSummary payment={payment} />
      <FormField label="Reason *" htmlFor="rejectReason" error={submitted ? (reasonError ?? undefined) : undefined}>
        <Textarea id="rejectReason" rows={3} aria-invalid={submitted && !!reasonError} value={reason} onChange={(e) => setReason(e.target.value)} />
      </FormField>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" variant="destructive" disabled={reject.isPending}>
          {reject.isPending ? 'Rejecting…' : 'Reject payment'}
        </Button>
      </DialogFooter>
    </form>
  )
}
