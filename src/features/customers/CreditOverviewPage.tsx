import { useQuery } from '@tanstack/react-query'

import { PageHeader } from '@/components/common/PageHeader'
import { QueryState } from '@/components/common/QueryState'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useApi } from '@/data/api-context'
import { paiseToRupees } from '@/domain/money'
import { formatCurrency, formatDate, formatPercent } from '@/lib/format'

import { AGING_BUCKETS, summarizeReceivables } from './credit-calc'
import { keys, useReceivables } from './queries'
import { ReceivablesTable } from './ReceivablesTable'

export function CreditOverviewPage() {
  const api = useApi()
  const invoices = useQuery({ queryKey: keys.openCredit, queryFn: () => api.sales.listInvoices({ onlyOpenCredit: true }) })
  const receivables = useReceivables(invoices.data)
  const settings = receivables.settings
  const rows = receivables.rows
    ? [...receivables.rows].sort((a, b) => b.daysOverdue - a.daysOverdue || a.invoice.invoiceDate.localeCompare(b.invoice.invoiceDate))
    : []
  const summary = summarizeReceivables(rows)

  return (
    <>
      <PageHeader title="Credit & dues" description={`Open credit invoices, aging and overdue interest as of ${formatDate(receivables.asOf)} (India time).`} />

      <QueryState
        isLoading={invoices.isLoading || receivables.isLoading}
        error={invoices.error ?? receivables.error}
        onRetry={() => {
          void invoices.refetch()
          receivables.refetch()
        }}
      >
        <div className="mb-4 grid gap-4 sm:grid-cols-3">
          <Card>
            <CardHeader>
              <CardDescription>Total outstanding</CardDescription>
              <CardTitle className="text-2xl tabular-nums">{formatCurrency(paiseToRupees(summary.outstandingPaise))}</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">{rows.length} open credit invoice(s)</CardContent>
          </Card>
          <Card className={summary.overduePaise > 0 ? 'border-destructive/40' : undefined}>
            <CardHeader>
              <CardDescription>Overdue</CardDescription>
              <CardTitle className={`text-2xl tabular-nums ${summary.overduePaise > 0 ? 'text-destructive' : ''}`}>
                {formatCurrency(paiseToRupees(summary.overduePaise))}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">{summary.overdueCount} invoice(s) past due date</CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardDescription>Interest accrued to date (estimate)</CardDescription>
              <CardTitle className="text-2xl tabular-nums">{formatCurrency(paiseToRupees(summary.interestPaise))}</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">Includes any interest already posted to ledgers</CardContent>
          </Card>
        </div>

        <Card className="mb-4">
          <CardHeader>
            <CardTitle>Aging</CardTitle>
            <CardDescription>Outstanding by days past due date</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {AGING_BUCKETS.map((b) => {
                const bucket = summary.buckets[b.key]
                const overdue = b.key !== 'not_due' && bucket.outstandingPaise > 0
                return (
                  <div key={b.key} className={`rounded-lg border p-3 ${overdue ? 'border-destructive/40 bg-destructive/5' : ''}`}>
                    <p className="text-xs text-muted-foreground">{b.label}</p>
                    <p className="text-lg font-semibold tabular-nums">{formatCurrency(paiseToRupees(bucket.outstandingPaise))}</p>
                    <p className="text-xs text-muted-foreground">{bucket.count} invoice(s)</p>
                  </div>
                )
              })}
            </div>
          </CardContent>
        </Card>

        <Card className="mb-4">
          <CardHeader>
            <CardTitle>Open credit invoices</CardTitle>
            <CardDescription>Most overdue first. Overdue rows are highlighted.</CardDescription>
          </CardHeader>
          <CardContent>
            <ReceivablesTable rows={rows} showCustomer graceDays={settings?.interestGraceDays ?? 0} />
          </CardContent>
        </Card>
      </QueryState>

      {settings && (
        <Card>
          <CardHeader>
            <CardTitle>Active credit rules</CardTitle>
            <CardDescription>From Settings; customers may override credit days and rate. Each invoice keeps the terms it was issued with.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-1.5 text-sm sm:grid-cols-2">
              <li>
                Default credit period: <strong>{settings.defaultCreditDays} days</strong> from invoice date
              </li>
              <li>
                Overdue interest: <strong>{formatPercent(settings.overdueInterestRatePercent)} per annum</strong>
              </li>
              <li>
                Method: <strong>simple interest, Actual/365</strong> on the unpaid amount; payments reduce it from their date
              </li>
              <li>
                Grace period: <strong>{settings.interestGraceDays} day(s)</strong> after the due date
              </li>
              <li>
                New credit when overdue: <strong>{settings.blockCreditWhenOverdue ? 'blocked' : 'allowed'}</strong>
              </li>
              <li>Interest is charged only when posted to the customer ledger.</li>
            </ul>
          </CardContent>
        </Card>
      )}
    </>
  )
}
