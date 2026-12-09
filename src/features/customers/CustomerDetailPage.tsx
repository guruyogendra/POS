import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Pencil, Wallet } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'

import { PageHeader } from '@/components/common/PageHeader'
import { EmptyState, QueryState } from '@/components/common/QueryState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useApi } from '@/data/api-context'
import type { Customer } from '@/data/models'
import { stateLabel } from '@/domain/indian-states'
import { paiseToRupees, rupeesToPaise } from '@/domain/money'
import { useAuth } from '@/features/auth/use-auth'
import { formatCurrency, formatDate } from '@/lib/format'

import { effectiveCustomerTerms, summarizeReceivables, toLedgerRows } from './credit-calc'
import { CustomerFormDialog } from './CustomerFormDialog'
import { GstStatusBadge } from './GstStatusBadge'
import { CUSTOMER_TYPE_LABELS, LEDGER_TYPE_LABELS } from './labels'
import { PaymentsTable } from './PaymentsTable'
import { keys, useBusinessSettings, useReceivables } from './queries'
import { ReceivablesTable } from './ReceivablesTable'
import { RecordReceiptDialog } from './RecordReceiptDialog'

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children || '—'}</dd>
    </div>
  )
}

export function CustomerDetailPage() {
  const { customerId = '' } = useParams()
  const api = useApi()
  const customer = useQuery({ queryKey: keys.customer(customerId), queryFn: () => api.customers.get(customerId), enabled: !!customerId })

  return (
    <QueryState isLoading={customer.isLoading} error={customer.error} onRetry={() => void customer.refetch()}>
      {customer.data && <CustomerDetail customer={customer.data} />}
    </QueryState>
  )
}

function CustomerDetail({ customer }: { customer: Customer }) {
  const api = useApi()
  const { can } = useAuth()
  const [editing, setEditing] = useState(false)
  const [receipt, setReceipt] = useState(false)
  const settings = useBusinessSettings()
  const canCredit = can('credit.view')
  const canInvoices = can('sales.view') || canCredit
  const canPayments = can('payments.record') || canCredit

  const ledger = useQuery({ queryKey: keys.ledger(customer.id), queryFn: () => api.credit.ledger(customer.id), enabled: canCredit })
  const ledgerRows = useMemo(() => (ledger.data ? toLedgerRows(ledger.data) : []), [ledger.data])
  const balancePaise = ledgerRows.at(-1)?.balancePaise ?? 0

  const invoices = useQuery({
    queryKey: keys.customerInvoices(customer.id),
    queryFn: () => api.sales.listInvoices({ customerId: customer.id }),
    enabled: canInvoices,
  })
  const receivables = useReceivables(invoices.data, canInvoices)
  const summary = receivables.rows ? summarizeReceivables(receivables.rows) : null

  const payments = useQuery({
    queryKey: keys.payments({ customerId: customer.id }),
    queryFn: () => api.payments.list({ customerId: customer.id }),
    enabled: canPayments,
  })
  const pendingPayments = (payments.data ?? []).filter((p) => p.status === 'pending_verification')

  const terms = settings.data ? effectiveCustomerTerms(settings.data, customer) : null
  const address = [customer.addressLine1, customer.addressLine2, customer.city, customer.stateName, customer.pincode].filter(Boolean).join(', ')

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-2 -ml-2">
        <Link to="/customers">
          <ArrowLeft aria-hidden /> Customers
        </Link>
      </Button>
      <PageHeader
        title={customer.name}
        description={customer.businessName ?? undefined}
        actions={
          <>
            {can('payments.record') && (
              <Button onClick={() => setReceipt(true)}>
                <Wallet aria-hidden /> Record receipt
              </Button>
            )}
            {can('customers.manage') && (
              <Button variant="outline" onClick={() => setEditing(true)}>
                <Pencil aria-hidden /> Edit
              </Button>
            )}
          </>
        }
      />

      <div className="mb-6 grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Profile</CardTitle>
            <CardDescription className="flex flex-wrap gap-1.5">
              <Badge variant={customer.customerType === 'wholesale' ? 'default' : 'secondary'}>{CUSTOMER_TYPE_LABELS[customer.customerType]}</Badge>
              <GstStatusBadge customer={customer} />
              {!customer.isActive && <Badge variant="outline">Inactive</Badge>}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-3">
              <Field label="Phone">{customer.phone}</Field>
              <Field label="Email">{customer.email}</Field>
              <Field label="GSTIN">{customer.gstin ? <span className="font-mono text-xs">{customer.gstin}</span> : 'Not registered'}</Field>
              <Field label="PAN">{customer.pan && <span className="font-mono text-xs">{customer.pan}</span>}</Field>
              <Field label="State (place of supply)">{customer.stateCode ? stateLabel(customer.stateCode) : null}</Field>
              <Field label="Invoices">{customer.gstin ? 'B2B (buyer GSTIN printed)' : 'B2C'}</Field>
              <div className="col-span-2">
                <Field label="Address">{address}</Field>
              </div>
              {customer.notes && (
                <div className="col-span-2">
                  <Field label="Notes">{customer.notes}</Field>
                </div>
              )}
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Credit terms</CardTitle>
            <CardDescription>{customer.creditAllowed ? 'Credit sales allowed' : 'Cash / immediate payment only'}</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-3">
              <Field label="Credit limit">{customer.creditAllowed ? (customer.creditLimit === null ? 'No limit' : formatCurrency(customer.creditLimit)) : '—'}</Field>
              <Field label="Credit period">{terms?.creditDaysLabel ?? '…'}</Field>
              <Field label="Overdue interest">{terms?.interestLabel ?? '…'}</Field>
              <Field label="Grace period">{terms?.graceLabel ?? '…'}</Field>
            </dl>
            <p className="mt-3 text-xs text-muted-foreground">
              Each invoice keeps the terms in force when it was issued; changes apply to new invoices.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Balance</CardTitle>
            <CardDescription>From the customer ledger (includes posted interest)</CardDescription>
          </CardHeader>
          <CardContent>
            {canCredit ? (
              <dl className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <dt className="text-xs text-muted-foreground">Balance due</dt>
                  <dd className={`text-2xl font-semibold tabular-nums ${balancePaise < 0 ? 'text-emerald-700 dark:text-emerald-400' : ''}`}>
                    {ledger.isLoading ? '…' : formatCurrency(paiseToRupees(balancePaise))}
                  </dd>
                  {balancePaise < 0 && <p className="text-xs text-muted-foreground">Advance held on account</p>}
                </div>
                <Field label="Overdue invoices">{summary ? `${formatCurrency(paiseToRupees(summary.overduePaise))} (${summary.overdueCount})` : '…'}</Field>
                <Field label="Overdue interest accrued (est.)">{summary ? formatCurrency(paiseToRupees(summary.interestPaise)) : '…'}</Field>
                {customer.creditAllowed && customer.creditLimit !== null && (
                  <Field label="Credit available">{formatCurrency(paiseToRupees(Math.max(0, rupeesToPaise(customer.creditLimit) - balancePaise)))}</Field>
                )}
                <Field label="Pending verification">
                  {pendingPayments.length ? `${formatCurrency(pendingPayments.reduce((s, p) => s + p.amount, 0))} (not credited)` : 'None'}
                </Field>
              </dl>
            ) : (
              <p className="text-sm text-muted-foreground">You do not have permission to view this customer's ledger.</p>
            )}
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue={canCredit ? 'ledger' : 'invoices'}>
        <TabsList>
          {canCredit && <TabsTrigger value="ledger">Ledger</TabsTrigger>}
          {canInvoices && <TabsTrigger value="invoices">Open invoices{receivables.rows ? ` (${receivables.rows.length})` : ''}</TabsTrigger>}
          {canPayments && <TabsTrigger value="payments">Payments</TabsTrigger>}
        </TabsList>

        {canCredit && (
          <TabsContent value="ledger">
            <Card>
              <CardContent>
                <QueryState isLoading={ledger.isLoading} error={ledger.error} onRetry={() => void ledger.refetch()}>
                  {ledgerRows.length === 0 ? (
                    <EmptyState title="No ledger entries yet" description="Credit invoices, confirmed payments and posted interest appear here." />
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Date</TableHead>
                          <TableHead>Type</TableHead>
                          <TableHead>Description</TableHead>
                          <TableHead className="text-right">Debit</TableHead>
                          <TableHead className="text-right">Credit</TableHead>
                          <TableHead className="text-right">Balance</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {ledgerRows.map((r) => (
                          <TableRow key={r.id}>
                            <TableCell>{formatDate(r.date)}</TableCell>
                            <TableCell>
                              <Badge variant="outline">{LEDGER_TYPE_LABELS[r.type]}</Badge>
                            </TableCell>
                            <TableCell className="max-w-md whitespace-normal">{r.description}</TableCell>
                            <TableCell className="text-right tabular-nums">{r.debitPaise ? formatCurrency(paiseToRupees(r.debitPaise)) : ''}</TableCell>
                            <TableCell className="text-right tabular-nums">{r.creditPaise ? formatCurrency(paiseToRupees(r.creditPaise)) : ''}</TableCell>
                            <TableCell className="text-right font-medium tabular-nums">{formatCurrency(paiseToRupees(r.balancePaise))}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </QueryState>
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {canInvoices && (
          <TabsContent value="invoices">
            <Card>
              <CardContent>
                <QueryState
                  isLoading={invoices.isLoading || receivables.isLoading}
                  error={invoices.error ?? receivables.error}
                  onRetry={() => {
                    void invoices.refetch()
                    receivables.refetch()
                  }}
                >
                  <ReceivablesTable rows={receivables.rows ?? []} showCustomer={false} graceDays={receivables.settings?.interestGraceDays ?? 0} />
                </QueryState>
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {canPayments && (
          <TabsContent value="payments">
            <Card>
              <CardContent>
                <QueryState isLoading={payments.isLoading} error={payments.error} onRetry={() => void payments.refetch()}>
                  <PaymentsTable payments={payments.data ?? []} showCustomer={false} emptyTitle="No payments from this customer yet" />
                </QueryState>
              </CardContent>
            </Card>
          </TabsContent>
        )}
      </Tabs>

      <CustomerFormDialog open={editing} onOpenChange={setEditing} customer={customer} />
      <RecordReceiptDialog open={receipt} onOpenChange={setReceipt} customerId={customer.id} />
    </>
  )
}
