import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, Boxes, CreditCard, Package, ReceiptIndianRupee, Wallet } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'

import { PageHeader } from '@/components/common/PageHeader'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card'
import { useApi } from '@/data/api-context'
import { todayInIndia } from '@/domain/dates'
import { ROLE_LABELS } from '@/domain/permissions'
import { useAuth } from '@/features/auth/use-auth'
import { formatCurrency, formatQuantity } from '@/lib/format'

function Stat({ title, value, hint, icon, to }: { title: string; value: ReactNode; hint?: string; icon: ReactNode; to?: string }) {
  const body = (
    <Card className="h-full transition-colors hover:bg-muted/40">
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
        <CardDescription>{title}</CardDescription>
        <span className="text-muted-foreground">{icon}</span>
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-semibold tabular-nums">{value}</div>
        {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  )
  return to ? <Link to={to}>{body}</Link> : body
}

export function DashboardPage() {
  const api = useApi()
  const { profile, can } = useAuth()
  const today = todayInIndia()

  const invoices = useQuery({
    queryKey: ['dashboard', 'invoices'],
    queryFn: () => api.sales.listInvoices({ limit: 300 }),
    enabled: can('sales.view') || can('credit.view'),
  })
  const rolls = useQuery({
    queryKey: ['dashboard', 'rolls'],
    queryFn: () => api.inventory.listRolls({ statuses: ['available', 'remnant'], limit: 1000 }),
    enabled: can('inventory.view'),
  })
  const pending = useQuery({
    queryKey: ['dashboard', 'pending-payments'],
    queryFn: () => api.payments.list({ status: 'pending_verification' }),
    enabled: can('payments.verify') || can('payments.record'),
  })
  const catalog = useQuery({ queryKey: ['dashboard', 'catalog'], queryFn: () => api.catalog.listItems(), enabled: can('catalog.view') })

  const todays = (invoices.data ?? []).filter((i) => i.invoiceDate === today && i.status === 'issued')
  const openCredit = (invoices.data ?? []).filter((i) => i.isCreditSale && i.status === 'issued' && i.outstanding > 0)
  const overdue = openCredit.filter((i) => i.dueDate && i.dueDate < today)
  const remnants = (rolls.data ?? []).filter((r) => r.status === 'remnant')
  const meters = (rolls.data ?? []).reduce((s, r) => s + r.remainingLength, 0)

  return (
    <>
      <PageHeader
        title={`Welcome, ${profile?.fullName ?? ''}`}
        description={`${profile?.organizationName ?? ''} · ${profile ? ROLE_LABELS[profile.role] : ''}`}
        actions={
          <>
            {can('sales.create') && (
              <Button asChild>
                <Link to="/pos">New sale</Link>
              </Button>
            )}
            {can('inventory.receive') && (
              <Button asChild variant="outline">
                <Link to="/inventory">Receive stock</Link>
              </Button>
            )}
          </>
        }
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {(can('sales.view') || can('credit.view')) && (
          <Stat
            title="Today's sales"
            value={formatCurrency(todays.reduce((s, i) => s + i.grandTotal, 0))}
            hint={`${todays.length} invoice(s) today`}
            icon={<ReceiptIndianRupee className="size-4" />}
            to="/invoices"
          />
        )}
        {can('credit.view') && (
          <Stat
            title="Credit outstanding"
            value={formatCurrency(openCredit.reduce((s, i) => s + i.outstanding, 0))}
            hint={`${openCredit.length} open credit invoice(s)`}
            icon={<CreditCard className="size-4" />}
            to="/credit"
          />
        )}
        {can('credit.view') && (
          <Stat
            title="Overdue"
            value={formatCurrency(overdue.reduce((s, i) => s + i.outstanding, 0))}
            hint={`${overdue.length} invoice(s) past due date`}
            icon={<AlertTriangle className="size-4" />}
            to="/credit"
          />
        )}
        {can('inventory.view') && (
          <Stat
            title="Fabric in stock"
            value={`${formatQuantity(meters)} m`}
            hint={`${rolls.data?.length ?? 0} rolls · ${remnants.length} remnant(s)`}
            icon={<Boxes className="size-4" />}
            to="/inventory"
          />
        )}
        {(can('payments.verify') || can('payments.record')) && (
          <Stat
            title="Payments awaiting verification"
            value={pending.data?.length ?? 0}
            hint="UPI / bank / cheque receipts not yet confirmed"
            icon={<Wallet className="size-4" />}
            to="/payments"
          />
        )}
        {can('catalog.view') && (
          <Stat
            title="Active variants"
            value={catalog.data?.length ?? 0}
            hint="Sellable product variants"
            icon={<Package className="size-4" />}
            to="/products"
          />
        )}
      </div>
    </>
  )
}
