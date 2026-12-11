import { useState } from 'react'
import { Link } from 'react-router'

import { EmptyState } from '@/components/common/QueryState'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { Payment } from '@/data/models'
import { useAuth } from '@/features/auth/use-auth'
import { formatCurrency, formatDate, formatDateTime } from '@/lib/format'

import { PAYMENT_EVIDENCE_LABELS, PAYMENT_METHOD_LABELS } from './labels'
import { RejectPaymentDialog, VerifyPaymentDialog } from './PaymentDialogs'
import { PaymentStatusBadge } from './shared'

export function PaymentsTable({ payments, showCustomer = true, emptyTitle = 'No payments' }: { payments: Payment[]; showCustomer?: boolean; emptyTitle?: string }) {
  const { can } = useAuth()
  const canVerify = can('payments.verify')
  /** UPI payments: owner and accountant only (payments.verify_upi; enforced in the database too). */
  const canVerifyPayment = (p: Payment) => (p.method === 'upi' ? can('payments.verify_upi') : can('payments.verify'))
  const [verifying, setVerifying] = useState<Payment | null>(null)
  const [rejecting, setRejecting] = useState<Payment | null>(null)

  if (payments.length === 0) return <EmptyState title={emptyTitle} />

  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Date</TableHead>
            {showCustomer && <TableHead>Customer</TableHead>}
            <TableHead>Method</TableHead>
            <TableHead>Reference</TableHead>
            <TableHead>Invoice</TableHead>
            <TableHead className="text-right">Amount</TableHead>
            <TableHead>Status</TableHead>
            {canVerify && <TableHead className="text-right">Actions</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {payments.map((p) => (
            <TableRow key={p.id}>
              <TableCell>
                {formatDate(p.paymentDate)}
                <div className="text-xs text-muted-foreground">Recorded {formatDateTime(p.recordedAt)}</div>
              </TableCell>
              {showCustomer && (
                <TableCell>
                  {p.customerId ? (
                    <Link to={`/customers/${p.customerId}`} className="hover:underline">
                      {p.customerName}
                    </Link>
                  ) : (
                    '—'
                  )}
                </TableCell>
              )}
              <TableCell>{PAYMENT_METHOD_LABELS[p.method]}</TableCell>
              <TableCell className="max-w-48">
                <span className="break-all">{p.reference ?? '—'}</span>
                {p.evidence && <div className="text-xs text-muted-foreground">{PAYMENT_EVIDENCE_LABELS[p.evidence]}</div>}
              </TableCell>
              <TableCell>
                {p.invoiceId ? (
                  <Link to={`/invoices/${p.invoiceId}`} className="hover:underline">
                    {p.invoiceNumber}
                  </Link>
                ) : (
                  <span className="text-muted-foreground">Auto</span>
                )}
              </TableCell>
              <TableCell className={`text-right tabular-nums ${p.status === 'confirmed' ? 'font-medium' : 'text-muted-foreground'}`}>
                {formatCurrency(p.amount)}
              </TableCell>
              <TableCell>
                <PaymentStatusBadge status={p.status} />
                {p.status === 'confirmed' && p.verifiedAt && p.method !== 'cash' && (
                  <div className="text-xs text-muted-foreground">Verified {formatDateTime(p.verifiedAt)}</div>
                )}
                {p.status === 'rejected' && p.rejectionReason && <div className="text-xs text-destructive">{p.rejectionReason}</div>}
              </TableCell>
              {canVerify && (
                <TableCell className="text-right">
                  {p.status === 'pending_verification' && !canVerifyPayment(p) && (
                    <span className="text-xs text-muted-foreground">UPI is verified by the owner or accountant</span>
                  )}
                  {p.status === 'pending_verification' && canVerifyPayment(p) && (
                    <div className="flex justify-end gap-2">
                      <Button size="sm" onClick={() => setVerifying(p)}>
                        Verify
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setRejecting(p)}>
                        Reject
                      </Button>
                    </div>
                  )}
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <VerifyPaymentDialog payment={verifying} onOpenChange={(o) => !o && setVerifying(null)} />
      <RejectPaymentDialog payment={rejecting} onOpenChange={(o) => !o && setRejecting(null)} />
    </>
  )
}
