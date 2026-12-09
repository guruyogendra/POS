import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import {
  AlertTriangle,
  ArrowLeftRight,
  CalendarClock,
  ChevronRight,
  CreditCard,
  History,
  PackageMinus,
  ReceiptIndianRupee,
  ShoppingBag,
  Store,
  Wallet,
  Warehouse,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'

import { PageHeader } from '@/components/common/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { WAREHOUSE_INVENTORY_PERMISSIONS } from '@/config/navigation'
import { useApi } from '@/data/api-context'
import type { LocationType, SaleChannel } from '@/data/models'
import { todayInIndia } from '@/domain/dates'
import { paiseToRupees, rupeesToPaise } from '@/domain/money'
import { ROLE_LABELS } from '@/domain/permissions'
import { useAuth } from '@/features/auth/use-auth'
import { CHANNEL_STYLE } from '@/features/inventory/channel-style'
import { sumStock } from '@/features/inventory/channels'
import { useMyLocations } from '@/features/inventory/queries'
import { LocationTypeBadge, MovementTypeBadge, SignedDelta, TransferStatusBadge } from '@/features/inventory/ui'
import { isReplenishmentDue } from '@/features/reports/report-logic'
import { formatCurrency, formatDate, formatDateTime, formatStock } from '@/lib/format'
import { cn } from '@/lib/utils'

import { creditFigures, daysBetween, salesOn, transferQueue } from './dashboard-logic'

const SALE_CHANNEL_STYLE: Record<SaleChannel, (typeof CHANNEL_STYLE)[LocationType]> = { retail: CHANNEL_STYLE.retail, wholesale: CHANNEL_STYLE.warehouse }

/** Renders a figure only once its query has loaded; never a placeholder number. */
function show<T>(q: Pick<UseQueryResult<T>, 'isSuccess' | 'isError'>, render: () => ReactNode): ReactNode {
  if (q.isError) return <span className="text-base font-normal text-destructive">Unavailable</span>
  return q.isSuccess ? render() : <span className="text-muted-foreground">—</span>
}

function KpiCard({
  title,
  icon,
  value,
  hint,
  to,
  accent,
  iconClass,
}: {
  title: string
  icon: ReactNode
  value: ReactNode
  hint?: ReactNode
  to?: string
  /** Left accent bar colour (retail emerald / wholesale indigo). */
  accent?: string
  iconClass?: string
}) {
  const body = (
    <Card className="relative h-full gap-2 transition-colors hover:bg-muted/40">
      {accent && <span className={cn('absolute inset-y-0 left-0 w-1', accent)} aria-hidden />}
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{title}</CardTitle>
        <span className={cn('flex size-8 items-center justify-center rounded-md bg-muted text-muted-foreground', iconClass)}>{icon}</span>
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-semibold tabular-nums">{value}</div>
        {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
      </CardContent>
    </Card>
  )
  return to ? (
    <Link to={to} className="block rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
      {body}
    </Link>
  ) : (
    body
  )
}

function ListCard({ title, icon, to, linkLabel, children }: { title: string; icon: ReactNode; to?: string; linkLabel?: string; children: ReactNode }) {
  return (
    <Card className="h-full gap-3">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2 text-sm font-medium">
          <span className="text-muted-foreground">{icon}</span>
          {title}
        </CardTitle>
        {to && (
          <Button asChild variant="ghost" size="sm" className="h-7 text-xs">
            <Link to={to}>
              {linkLabel ?? 'View all'} <ChevronRight aria-hidden />
            </Link>
          </Button>
        )}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  )
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sm text-muted-foreground">{children}</p>
}

function Rows({ children }: { children: ReactNode }) {
  return <ul className="divide-y text-sm">{children}</ul>
}

function ChannelBadge({ channel }: { channel: SaleChannel }) {
  const s = SALE_CHANNEL_STYLE[channel]
  return (
    <Badge variant="outline" className={cn('font-normal', s.icon)} data-channel={channel}>
      {channel === 'retail' ? 'Retail' : 'Wholesale'}
    </Badge>
  )
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className="mt-8 mb-3 text-xs font-semibold tracking-wider text-muted-foreground uppercase first:mt-0">{children}</h2>
}

export function DashboardPage() {
  const api = useApi()
  const { profile, can } = useAuth()
  const today = todayInIndia()

  // What this role may see. UI only: RLS decides which rows come back.
  const seesSales = can('sales.view') || can('credit.view')
  const seesWholesaleSales = can('sales.wholesale') || can('reports.view')
  const seesStock = can('inventory.view')
  const seesWarehouseStock = seesStock && WAREHOUSE_INVENTORY_PERMISSIONS.some(can)
  const seesCredit = can('credit.view')
  const seesPayments = can('payments.verify') || can('payments.record')
  const canApprove = can('transfers.approve')
  const canTransfer = can('inventory.transfer')
  const seesTransfers = canApprove || canTransfer

  const invoices = useQuery({ queryKey: ['dashboard', 'invoices'], queryFn: () => api.sales.listInvoices({ limit: 500 }), enabled: seesSales })
  const openCredit = useQuery({
    queryKey: ['dashboard', 'open-credit'],
    queryFn: () => api.sales.listInvoices({ onlyOpenCredit: true, limit: 1000 }),
    enabled: seesCredit,
  })
  const pending = useQuery({
    queryKey: ['dashboard', 'pending-payments'],
    queryFn: () => api.payments.list({ status: 'pending_verification' }),
    enabled: seesPayments,
  })
  const locations = useMyLocations()
  const position = useQuery({ queryKey: ['dashboard', 'inventory-position'], queryFn: () => api.reports.inventoryPosition(), enabled: seesStock })
  const lowStock = useQuery({ queryKey: ['dashboard', 'low-stock'], queryFn: () => api.reorder.lowStock(), enabled: seesStock })
  const movements = useQuery({ queryKey: ['dashboard', 'movements'], queryFn: () => api.inventory.movements({ limit: 8 }), enabled: seesStock })
  const openTransfers = useQuery({
    queryKey: ['dashboard', 'open-transfers'],
    queryFn: () => api.transfers.list({ status: ['requested', 'approved', 'dispatched'] }),
    enabled: seesTransfers,
  })
  const monthStart = `${today.slice(0, 7)}-01`
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api.settings.get(), enabled: seesTransfers })
  const replenishmentDay = settings.data?.replenishmentDayOfMonth ?? null
  const monthTransfers = useQuery({
    queryKey: ['dashboard', 'transfers-this-month', monthStart],
    queryFn: () => api.transfers.list({ since: monthStart, limit: 1000 }),
    enabled: seesTransfers && replenishmentDay !== null,
  })

  const sales = salesOn(invoices.data ?? [], today)
  // Retail-only roles (cashier) get a retail-only list; RLS still decides what is readable.
  const recentSales = (invoices.data ?? []).filter((i) => seesWholesaleSales || i.channel === 'retail').slice(0, 6)
  const credit = creditFigures(openCredit.data ?? [], today)
  const queue = transferQueue(openTransfers.data ?? [])
  const types = new Set((locations.data ?? []).map((l) => l.locationType))
  const stockOf = (type: LocationType) => sumStock((position.data ?? []).filter((r) => r.locationType === type))
  const lowOf = (type: LocationType) => (lowStock.data ?? []).filter((r) => r.locationType === type).length
  const pendingTotal = paiseToRupees((pending.data ?? []).reduce((s, p) => s + rupeesToPaise(p.amount), 0))
  const replenishmentDue = monthTransfers.isSuccess && isReplenishmentDue(replenishmentDay, today, monthTransfers.data)
  const stockCards = ([seesStock && types.has('retail') ? 'retail' : null, seesWarehouseStock && types.has('warehouse') ? 'warehouse' : null] as const).filter(
    (t): t is LocationType => t !== null,
  )

  const stockCard = (type: LocationType) => {
    const s = CHANNEL_STYLE[type]
    const st = stockOf(type)
    const low = lowOf(type)
    return (
      <KpiCard
        key={type}
        title={type === 'retail' ? 'Retail shop stock' : 'Warehouse stock'}
        icon={type === 'retail' ? <Store className="size-4" /> : <Warehouse className="size-4" />}
        accent={s.accent}
        iconClass={s.icon}
        to={`/inventory/${type}`}
        value={show(position, () => formatStock(st.meters, 'meter'))}
        hint={
          position.isSuccess && (
            <>
              <p>
                {st.rolls} roll{st.rolls === 1 ? '' : 's'} · {formatStock(st.pieces, 'piece')}
              </p>
              {lowStock.isSuccess && <p className={cn(low > 0 && 'text-destructive')}>{low} item(s) below reorder level</p>}
            </>
          )
        }
      />
    )
  }

  return (
    <>
      <PageHeader
        title={`Welcome, ${profile?.fullName ?? ''}`}
        description={`${profile?.organizationName ?? ''} · ${profile ? ROLE_LABELS[profile.role] : ''} · ${formatDate(today)}`}
        actions={
          <>
            {can('sales.create') && (
              <Button asChild className="bg-emerald-600 text-white hover:bg-emerald-700">
                <Link to="/pos/retail">
                  <ShoppingBag aria-hidden /> Retail POS
                </Link>
              </Button>
            )}
            {can('sales.wholesale') && (
              <Button asChild className="bg-indigo-600 text-white hover:bg-indigo-700">
                <Link to="/pos/wholesale">
                  <ReceiptIndianRupee aria-hidden /> Wholesale POS
                </Link>
              </Button>
            )}
          </>
        }
      />

      {seesSales && (
        <>
          <SectionTitle>Today&apos;s sales</SectionTitle>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <KpiCard
              title="Retail sales today"
              icon={<ShoppingBag className="size-4" />}
              accent={CHANNEL_STYLE.retail.accent}
              iconClass={CHANNEL_STYLE.retail.icon}
              value={show(invoices, () => formatCurrency(sales.retail.amount))}
              hint={invoices.isSuccess && `${sales.retail.count} invoice(s)`}
              to="/invoices"
            />
            {seesWholesaleSales && (
              <KpiCard
                title="Wholesale sales today"
                icon={<ReceiptIndianRupee className="size-4" />}
                accent={CHANNEL_STYLE.warehouse.accent}
                iconClass={CHANNEL_STYLE.warehouse.icon}
                value={show(invoices, () => formatCurrency(sales.wholesale.amount))}
                hint={invoices.isSuccess && `${sales.wholesale.count} invoice(s)`}
                to="/invoices"
              />
            )}
            {seesWholesaleSales && (
              <KpiCard
                title="Total sales today"
                icon={<ReceiptIndianRupee className="size-4" />}
                value={show(invoices, () => formatCurrency(sales.total.amount))}
                hint={invoices.isSuccess && `${sales.total.count} invoice(s), cancelled excluded`}
                to="/invoices"
              />
            )}
          </div>
        </>
      )}

      {seesStock && (
        <>
          <SectionTitle>Stock</SectionTitle>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {stockCards.map(stockCard)}
            {seesTransfers && (
              <KpiCard
                title="Pending stock transfers"
                icon={<ArrowLeftRight className="size-4" />}
                to="/inventory/transfers"
                value={show(openTransfers, () => queue.open.length)}
                hint={
                  openTransfers.isSuccess && (
                    <p>
                      {queue.requested} awaiting approval · {queue.approved} awaiting dispatch · {queue.dispatched} in transit
                    </p>
                  )
                }
              />
            )}
            {replenishmentDue && (
              <KpiCard
                title="Monthly replenishment due"
                icon={<CalendarClock className="size-4" />}
                iconClass="bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-100"
                value="Not requested yet"
                hint={`Reminder day: ${replenishmentDay} of each month. No warehouse → retail transfer has been requested this month. Reminder only — nothing is created automatically.`}
                to="/inventory/retail?tab=low-stock"
              />
            )}
          </div>
          {locations.isSuccess && stockCards.length === 0 && <Empty>No stock locations are assigned to you yet.</Empty>}
        </>
      )}

      {(seesCredit || seesPayments) && (
        <>
          <SectionTitle>Money</SectionTitle>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {seesCredit && (
              <KpiCard
                title="Credit outstanding"
                icon={<CreditCard className="size-4" />}
                value={show(openCredit, () => formatCurrency(credit.outstanding))}
                hint={openCredit.isSuccess && `${credit.openCount} open credit invoice(s)`}
                to="/credit"
              />
            )}
            {seesCredit && (
              <KpiCard
                title="Overdue invoices"
                icon={<AlertTriangle className="size-4" />}
                iconClass={credit.overdueCount > 0 ? 'bg-destructive/10 text-destructive' : undefined}
                value={show(openCredit, () => formatCurrency(credit.overdue))}
                hint={openCredit.isSuccess && `${credit.overdueCount} invoice(s) past due date`}
                to="/credit"
              />
            )}
            {seesPayments && (
              <KpiCard
                title="Payments awaiting verification"
                icon={<Wallet className="size-4" />}
                value={show(pending, () => pending.data?.length ?? 0)}
                hint={pending.isSuccess && `${formatCurrency(pendingTotal)} in UPI / bank / cheque receipts not yet confirmed`}
                to="/payments"
              />
            )}
          </div>
        </>
      )}

      {(seesStock || seesSales || seesTransfers || seesCredit) && (
        <>
          <SectionTitle>Activity</SectionTitle>
          <div className="grid gap-4 lg:grid-cols-2">
            {seesStock && (
              <ListCard title="Low stock" icon={<PackageMinus className="size-4" />} to={`/inventory/${stockCards[0] ?? 'retail'}?tab=low-stock`}>
                {show(lowStock, () =>
                  (lowStock.data ?? []).length === 0 ? (
                    <Empty>Nothing is below its reorder level.</Empty>
                  ) : (
                    <Rows>
                      {(lowStock.data ?? []).slice(0, 6).map((r) => (
                        <li key={`${r.variantId}:${r.warehouseId}`} className="flex items-center justify-between gap-3 py-2">
                          <div className="min-w-0">
                            <div className="truncate">{r.productName}</div>
                            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                              <span className="font-mono">{r.sku}</span>
                              <span>· {r.locationName}</span>
                              <LocationTypeBadge type={r.locationType} />
                            </div>
                          </div>
                          <div className="text-right text-xs whitespace-nowrap tabular-nums">
                            <div className="font-medium text-destructive">{formatStock(r.quantity, r.uom)}</div>
                            <div className="text-muted-foreground">min {formatStock(r.minQuantity, r.uom)}</div>
                          </div>
                        </li>
                      ))}
                    </Rows>
                  ),
                )}
              </ListCard>
            )}

            {seesTransfers && (
              <ListCard title="Open stock transfers" icon={<ArrowLeftRight className="size-4" />} to="/inventory/transfers">
                {show(openTransfers, () =>
                  queue.open.length === 0 ? (
                    <Empty>No transfers waiting.</Empty>
                  ) : (
                    <Rows>
                      {queue.open.slice(0, 6).map((t) => (
                        <li key={t.id}>
                          <Link to={`/inventory/transfers?open=${t.id}`} className="flex items-center justify-between gap-3 py-2 hover:underline">
                            <div className="min-w-0">
                              <div className="font-mono text-xs">{t.transferNumber}</div>
                              <div className="truncate text-xs text-muted-foreground">
                                {t.fromName ?? 'Other location'} → {t.toName ?? 'Other location'} · {formatDate(t.transferDate)}
                              </div>
                            </div>
                            <TransferStatusBadge status={t.status} />
                          </Link>
                        </li>
                      ))}
                    </Rows>
                  ),
                )}
              </ListCard>
            )}

            {seesCredit && (
              <ListCard title="Overdue invoices" icon={<AlertTriangle className="size-4" />} to="/credit">
                {show(openCredit, () =>
                  credit.overdueInvoices.length === 0 ? (
                    <Empty>No overdue invoices.</Empty>
                  ) : (
                    <Rows>
                      {credit.overdueInvoices.slice(0, 6).map((i) => (
                        <li key={i.id}>
                          <Link to={`/invoices/${i.id}`} className="flex items-center justify-between gap-3 py-2 hover:underline">
                            <div className="min-w-0">
                              <div className="truncate">{i.customerName || 'Walk-in customer'}</div>
                              <div className="text-xs text-muted-foreground">
                                <span className="font-mono">{i.invoiceNumber}</span> · due {formatDate(i.dueDate)} ·{' '}
                                <span className="text-destructive">{daysBetween(i.dueDate ?? today, today)} day(s) overdue</span>
                              </div>
                            </div>
                            <span className="font-medium whitespace-nowrap tabular-nums">{formatCurrency(i.outstanding)}</span>
                          </Link>
                        </li>
                      ))}
                    </Rows>
                  ),
                )}
              </ListCard>
            )}

            {seesSales && (
              <ListCard title="Recent sales" icon={<ReceiptIndianRupee className="size-4" />} to="/invoices">
                {show(invoices, () =>
                  recentSales.length === 0 ? (
                    <Empty>No invoices yet.</Empty>
                  ) : (
                    <Rows>
                      {recentSales.map((i) => (
                        <li key={i.id}>
                          <Link to={`/invoices/${i.id}`} className="flex items-center justify-between gap-3 py-2 hover:underline">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="truncate">{i.customerName || 'Walk-in customer'}</span>
                                <ChannelBadge channel={i.channel} />
                                {i.status === 'cancelled' && <Badge variant="destructive">Cancelled</Badge>}
                              </div>
                              <div className="text-xs text-muted-foreground">
                                <span className="font-mono">{i.invoiceNumber}</span> · {formatDate(i.invoiceDate)}
                              </div>
                            </div>
                            <span className={cn('font-medium whitespace-nowrap tabular-nums', i.status === 'cancelled' && 'text-muted-foreground line-through')}>
                              {formatCurrency(i.grandTotal)}
                            </span>
                          </Link>
                        </li>
                      ))}
                    </Rows>
                  ),
                )}
              </ListCard>
            )}

            {seesStock && (
              <ListCard title="Recent stock movements" icon={<History className="size-4" />} to={`/inventory/${stockCards[0] ?? 'retail'}?tab=movements`}>
                {show(movements, () =>
                  (movements.data ?? []).length === 0 ? (
                    <Empty>No stock movements yet.</Empty>
                  ) : (
                    <Rows>
                      {(movements.data ?? []).map((m) => (
                        <li key={m.id} className="flex items-center justify-between gap-3 py-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <MovementTypeBadge type={m.type} />
                              <span className="truncate">{m.productName}</span>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                              <span>{formatDateTime(m.createdAt)}</span>
                              <span>· {m.warehouseName}</span>
                              <LocationTypeBadge type={m.locationType} />
                            </div>
                          </div>
                          <SignedDelta value={m.delta}>{formatStock(Math.abs(m.delta), m.uom)}</SignedDelta>
                        </li>
                      ))}
                    </Rows>
                  ),
                )}
              </ListCard>
            )}
          </div>
        </>
      )}
    </>
  )
}
