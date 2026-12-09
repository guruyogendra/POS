import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, ArrowLeftRight, Boxes, CalendarClock, CreditCard, Package, PackageMinus, ReceiptIndianRupee, Wallet } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'

import { PageHeader } from '@/components/common/PageHeader'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card'
import { useApi } from '@/data/api-context'
import { todayInIndia } from '@/domain/dates'
import { ROLE_LABELS } from '@/domain/permissions'
import { useAuth } from '@/features/auth/use-auth'
import { stockSummary, isReplenishmentDue } from '@/features/reports/report-logic'
import { formatCurrency, formatStock } from '@/lib/format'

function Stat({ title, value, hint, icon, to }: { title: string; value: ReactNode; hint?: ReactNode; icon: ReactNode; to?: string }) {
  const body = (
    <Card className="h-full transition-colors hover:bg-muted/40">
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
        <CardDescription>{title}</CardDescription>
        <span className="text-muted-foreground">{icon}</span>
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-semibold tabular-nums">{value}</div>
        {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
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
  // Location-scoped by the database: each role only gets the locations it may see.
  const position = useQuery({ queryKey: ['dashboard', 'inventory-position'], queryFn: () => api.reports.inventoryPosition(), enabled: can('inventory.view') })
  const lowStock = useQuery({ queryKey: ['dashboard', 'low-stock'], queryFn: () => api.reorder.lowStock(), enabled: can('inventory.view') })
  const canApprove = can('transfers.approve')
  const canTransfer = can('inventory.transfer')
  const openTransfers = useQuery({
    queryKey: ['dashboard', 'open-transfers'],
    queryFn: () => api.transfers.list({ status: ['requested', 'approved'] }),
    enabled: canApprove || canTransfer,
  })
  const monthStart = `${today.slice(0, 7)}-01`
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api.settings.get(), enabled: canApprove || canTransfer })
  const replenishmentDay = settings.data?.replenishmentDayOfMonth ?? null
  const monthTransfers = useQuery({
    queryKey: ['dashboard', 'transfers-this-month', monthStart],
    queryFn: () => api.transfers.list({ since: monthStart, limit: 1000 }),
    enabled: (canApprove || canTransfer) && replenishmentDay !== null,
  })

  const todays = (invoices.data ?? []).filter((i) => i.invoiceDate === today && i.status === 'issued')
  const openCredit = (invoices.data ?? []).filter((i) => i.isCreditSale && i.status === 'issued' && i.outstanding > 0)
  const overdue = openCredit.filter((i) => i.dueDate && i.dueDate < today)
  const remnants = (rolls.data ?? []).filter((r) => r.status === 'remnant')
  const stock = stockSummary(position.data ?? [])
  const stockTypes = new Set((position.data ?? []).map((r) => r.locationType))
  const awaitingApproval = (openTransfers.data ?? []).filter((t) => t.status === 'requested').length
  const awaitingDispatch = (openTransfers.data ?? []).filter((t) => t.status === 'approved').length
  const replenishmentDue = monthTransfers.isSuccess && isReplenishmentDue(replenishmentDay, today, monthTransfers.data)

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
            title="Stock on hand"
            value={
              <span className="flex flex-col">
                <span>{formatStock(stock.total.meters, 'meter')}</span>
                {stock.total.pieces !== 0 && <span className="text-lg">{formatStock(stock.total.pieces, 'piece')}</span>}
              </span>
            }
            hint={
              <>
                {stockTypes.has('retail') && (
                  <p>
                    Retail shop: {formatStock(stock.retail.meters, 'meter')} · {formatStock(stock.retail.pieces, 'piece')}
                  </p>
                )}
                {stockTypes.has('warehouse') && (
                  <p>
                    Warehouse: {formatStock(stock.warehouse.meters, 'meter')} · {formatStock(stock.warehouse.pieces, 'piece')}
                  </p>
                )}
                <p>
                  {rolls.data?.length ?? 0} rolls · {remnants.length} remnant(s)
                </p>
              </>
            }
            icon={<Boxes className="size-4" />}
            to="/reports"
          />
        )}
        {can('inventory.view') && (
          <Stat
            title="Low stock"
            value={lowStock.data?.length ?? 0}
            hint="Items below their reorder level at your locations"
            icon={<PackageMinus className="size-4" />}
            to="/reports?tab=low-stock"
          />
        )}
        {(canApprove || canTransfer) && (
          <Stat
            title="Transfers awaiting action"
            value={(canApprove ? awaitingApproval : 0) + (canTransfer ? awaitingDispatch : 0)}
            hint={
              <>
                {canApprove && <p>{awaitingApproval} requested — awaiting approval</p>}
                {canTransfer && <p>{awaitingDispatch} approved — awaiting dispatch</p>}
              </>
            }
            icon={<ArrowLeftRight className="size-4" />}
            to="/reports?tab=transfers"
          />
        )}
        {replenishmentDue && (
          <Stat
            title="Monthly replenishment due"
            value="Not requested yet"
            hint={`Reminder day: ${replenishmentDay} of each month. No warehouse → retail transfer has been requested this month yet. Reminder only — nothing is created automatically.`}
            icon={<CalendarClock className="size-4" />}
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
