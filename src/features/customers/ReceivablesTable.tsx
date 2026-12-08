import { useMutation } from '@tanstack/react-query'
import { Calculator } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'

import { EmptyState } from '@/components/common/QueryState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useApi } from '@/data/api-context'
import { errorMessage } from '@/data/errors'
import { paiseToRupees } from '@/domain/money'
import { useAuth } from '@/features/auth/use-auth'
import { formatCurrency, formatDate, formatPercent } from '@/lib/format'

import type { ReceivableRow } from './credit-calc'
import { useInvalidateCreditData } from './queries'

export function ReceivablesTable({ rows, showCustomer, graceDays }: { rows: ReceivableRow[]; showCustomer: boolean; graceDays: number }) {
  const [selected, setSelected] = useState<ReceivableRow | null>(null)
  if (rows.length === 0) return <EmptyState title="No open invoices" description="Nothing is outstanding." />

  const total = (f: (r: ReceivableRow) => number) => rows.reduce((s, r) => s + f(r), 0)
  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Invoice</TableHead>
            {showCustomer && <TableHead>Customer</TableHead>}
            <TableHead>Date</TableHead>
            <TableHead>Due date</TableHead>
            <TableHead className="text-right">Days overdue</TableHead>
            <TableHead className="text-right">Total</TableHead>
            <TableHead className="text-right">Paid</TableHead>
            <TableHead className="text-right">Outstanding</TableHead>
            <TableHead className="text-right">Interest to date</TableHead>
            <TableHead className="text-right">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => {
            const overdue = r.daysOverdue > 0
            return (
              <TableRow key={r.invoice.id} className={overdue ? 'bg-destructive/5' : undefined}>
                <TableCell>
                  <Link to={`/invoices/${r.invoice.id}`} className="font-medium hover:underline">
                    {r.invoice.invoiceNumber}
                  </Link>
                  {!r.invoice.isCreditSale && <div className="text-xs text-muted-foreground">Unpaid cash bill</div>}
                </TableCell>
                {showCustomer && (
                  <TableCell>
                    {r.invoice.customerId ? (
                      <Link to={`/customers/${r.invoice.customerId}`} className="hover:underline">
                        {r.invoice.customerName || 'Customer'}
                      </Link>
                    ) : (
                      r.invoice.customerName || '—'
                    )}
                  </TableCell>
                )}
                <TableCell>{formatDate(r.invoice.invoiceDate)}</TableCell>
                <TableCell>{formatDate(r.invoice.dueDate)}</TableCell>
                <TableCell className="text-right">
                  {overdue ? <Badge variant="destructive">{r.daysOverdue} days</Badge> : <span className="text-muted-foreground">Not due</span>}
                </TableCell>
                <TableCell className="text-right tabular-nums">{formatCurrency(r.invoice.grandTotal)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatCurrency(r.invoice.amountPaid)}</TableCell>
                <TableCell className="text-right font-medium tabular-nums">{formatCurrency(r.invoice.outstanding)}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatCurrency(paiseToRupees(r.interestPaise))}
                  {r.invoice.isCreditSale && <div className="text-xs text-muted-foreground">@ {formatPercent(r.ratePercent)} p.a.</div>}
                </TableCell>
                <TableCell className="text-right">
                  {r.invoice.isCreditSale && (
                    <Button size="icon-sm" variant="outline" onClick={() => setSelected(r)} title="Interest: check with server / post to ledger">
                      <Calculator aria-hidden />
                      <span className="sr-only">Interest for {r.invoice.invoiceNumber}</span>
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell colSpan={showCustomer ? 7 : 6}>Total ({rows.length})</TableCell>
            <TableCell className="text-right tabular-nums">{formatCurrency(paiseToRupees(total((r) => r.outstandingPaise)))}</TableCell>
            <TableCell className="text-right tabular-nums">{formatCurrency(paiseToRupees(total((r) => r.interestPaise)))}</TableCell>
            <TableCell />
          </TableRow>
        </TableFooter>
      </Table>
      <p className="mt-2 text-xs text-muted-foreground">
        Interest to date is an estimate computed in the browser (simple interest, Actual/365, from due date + {graceDays} grace day(s), reduced by
        payments from their date). It is not charged until posted to the ledger.
      </p>
      <InterestDialog row={selected} onOpenChange={(o) => !o && setSelected(null)} />
    </>
  )
}

function InterestDialog({ row, onOpenChange }: { row: ReceivableRow | null; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={!!row} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Overdue interest · {row?.invoice.invoiceNumber}</DialogTitle>
          <DialogDescription>Simple interest at the rate fixed on the invoice, Actual/365, on the unpaid amount.</DialogDescription>
        </DialogHeader>
        {row && <InterestBody key={row.invoice.id} row={row} onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function InterestBody({ row, onClose }: { row: ReceivableRow; onClose: () => void }) {
  const api = useApi()
  const { can } = useAuth()
  const invalidate = useInvalidateCreditData()
  const check = useMutation({ mutationFn: () => api.credit.interest(row.invoice.id), onError: (e) => toast.error(errorMessage(e)) })
  const post = useMutation({
    mutationFn: () => api.credit.postInterest(row.invoice.id),
    onSuccess: async (amount) => {
      if (amount > 0) toast.success(`${formatCurrency(amount)} interest posted to the customer ledger`)
      else toast.info('Nothing to post — interest up to today is already in the ledger')
      await invalidate()
      check.mutate()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const server = check.data

  return (
    <div className="grid gap-4">
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Outstanding</dt>
        <dd className="text-right tabular-nums">{formatCurrency(row.invoice.outstanding)}</dd>
        <dt className="text-muted-foreground">Due date</dt>
        <dd className="text-right">{formatDate(row.invoice.dueDate)}</dd>
        <dt className="text-muted-foreground">Days overdue</dt>
        <dd className="text-right tabular-nums">{row.daysOverdue}</dd>
        <dt className="text-muted-foreground">Rate</dt>
        <dd className="text-right">{formatPercent(row.ratePercent)} p.a.</dd>
        <dt className="text-muted-foreground">Accrued to today (browser estimate)</dt>
        <dd className="text-right font-medium tabular-nums">{formatCurrency(paiseToRupees(row.interestPaise))}</dd>
      </dl>

      {server && (
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 rounded-lg border bg-muted/40 p-3 text-sm" aria-label="Server calculation">
          <dt className="text-muted-foreground">Server: accrued as of {formatDate(server.asOf)}</dt>
          <dd className="text-right font-medium tabular-nums">{formatCurrency(server.interestAccrued)}</dd>
          <dt className="text-muted-foreground">Already posted to ledger</dt>
          <dd className="text-right tabular-nums">{formatCurrency(server.interestPosted)}</dd>
          <dt className="text-muted-foreground">Not yet posted</dt>
          <dd className="text-right tabular-nums">{formatCurrency(server.interestUnposted)}</dd>
          {paiseToRupees(row.interestPaise) !== server.interestAccrued && (
            <dd className="col-span-2 text-xs text-amber-700 dark:text-amber-400">
              The server figure differs from the browser estimate (data may have changed). The server figure is what gets posted.
            </dd>
          )}
        </dl>
      )}

      {can('credit.manage') && (
        <p className="text-xs text-muted-foreground">
          “Post interest to ledger” debits the customer with interest accrued up to today that has not been posted yet. It is safe to repeat:
          posting again on the same day adds nothing.
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => check.mutate()} disabled={check.isPending}>
          {check.isPending ? 'Checking…' : 'Check with server'}
        </Button>
        {can('credit.manage') && (
          <Button type="button" onClick={() => post.mutate()} disabled={post.isPending}>
            {post.isPending ? 'Posting…' : 'Post interest to ledger'}
          </Button>
        )}
        <Button type="button" variant="ghost" onClick={onClose}>
          Close
        </Button>
      </DialogFooter>
    </div>
  )
}
