import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Ban, FileText, Printer, Receipt } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'

import { NativeSelect } from '@/components/common/NativeSelect'
import { PageHeader } from '@/components/common/PageHeader'
import { EmptyState, QueryState } from '@/components/common/QueryState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { useApi } from '@/data/api-context'
import { errorMessage } from '@/data/errors'
import type { InvoiceSummary } from '@/data/models'
import { todayInIndia } from '@/domain/dates'
import { RequirePermission } from '@/features/auth/RequirePermission'
import { useAuth } from '@/features/auth/use-auth'
import { formatCurrency, formatDate } from '@/lib/format'

import { CollectPaymentPanel } from './CollectPaymentPanel'
import { InvoiceDocument } from './InvoiceDocument'
import { PosReceipt } from './PosReceipt'

function StatusBadge({ inv }: { inv: InvoiceSummary }) {
  if (inv.status === 'cancelled') return <Badge variant="destructive">Cancelled</Badge>
  if (inv.outstanding <= 0) return <Badge variant="secondary">Paid</Badge>
  if (inv.isCreditSale && inv.dueDate && inv.dueDate < todayInIndia()) return <Badge variant="destructive">Overdue</Badge>
  return <Badge variant="outline">{inv.isCreditSale ? 'Credit · open' : 'Unpaid / pending'}</Badge>
}

export function InvoicesPage() {
  const api = useApi()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<'all' | 'open' | 'paid' | 'cancelled' | 'credit'>('all')
  const [channel, setChannel] = useState<'all' | 'retail' | 'wholesale'>('all')
  const invoices = useQuery({ queryKey: ['invoices', 'list'], queryFn: () => api.sales.listInvoices({ limit: 500 }) })

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase()
    return (invoices.data ?? []).filter((i) => {
      if (term && !i.invoiceNumber.toLowerCase().includes(term) && !i.customerName.toLowerCase().includes(term)) return false
      if (channel !== 'all' && i.channel !== channel) return false
      if (status === 'open') return i.status === 'issued' && i.outstanding > 0
      if (status === 'paid') return i.status === 'issued' && i.outstanding <= 0
      if (status === 'cancelled') return i.status === 'cancelled'
      if (status === 'credit') return i.isCreditSale
      return true
    })
  }, [invoices.data, search, status, channel])

  return (
    <RequirePermission anyOf={['sales.view', 'credit.view']}>
      <PageHeader title="Invoices" description="Latest 500 invoices. Outstanding counts only verified payments." />
      <Card>
        <CardContent className="grid gap-4">
          <div className="flex flex-wrap gap-2">
            <Input aria-label="Search invoices" placeholder="Invoice number or customer…" className="max-w-xs" value={search} onChange={(e) => setSearch(e.target.value)} />
            <NativeSelect aria-label="Status filter" className="max-w-44" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
              <option value="all">All</option>
              <option value="open">Open (balance due)</option>
              <option value="paid">Paid</option>
              <option value="credit">Credit sales</option>
              <option value="cancelled">Cancelled</option>
            </NativeSelect>
            <NativeSelect aria-label="Sale type filter" className="max-w-40" value={channel} onChange={(e) => setChannel(e.target.value as typeof channel)}>
              <option value="all">Retail + wholesale</option>
              <option value="retail">Retail only</option>
              <option value="wholesale">Wholesale only</option>
            </NativeSelect>
          </div>
          <QueryState isLoading={invoices.isLoading} error={invoices.error} onRetry={() => void invoices.refetch()}>
            {rows.length === 0 ? (
              <EmptyState title="No invoices" description="Invoices created from the POS appear here." />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Invoice</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Customer</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead className="text-right">Balance</TableHead>
                    <TableHead>Due</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((i) => (
                    <TableRow key={i.id} className="cursor-pointer" onClick={() => navigate(`/invoices/${i.id}`)}>
                      <TableCell className="font-medium">
                        <Link to={`/invoices/${i.id}`} onClick={(e) => e.stopPropagation()}>{i.invoiceNumber}</Link>
                      </TableCell>
                      <TableCell>{formatDate(i.invoiceDate)}</TableCell>
                      <TableCell>{i.customerName}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className={i.channel === 'retail' ? 'border-emerald-500 text-emerald-700' : 'border-indigo-500 text-indigo-700'}>
                          {i.channel === 'retail' ? 'Retail' : 'Wholesale'}
                        </Badge>
                        {i.isCreditSale && <span className="ml-1 text-xs text-muted-foreground">credit</span>}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{formatCurrency(i.grandTotal)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatCurrency(i.outstanding)}</TableCell>
                      <TableCell>{formatDate(i.dueDate)}</TableCell>
                      <TableCell><StatusBadge inv={i} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </QueryState>
        </CardContent>
      </Card>
    </RequirePermission>
  )
}

export function InvoiceDetailPage() {
  const { invoiceId = '' } = useParams()
  const [params] = useSearchParams()
  const api = useApi()
  const { can, isPreview } = useAuth()
  const queryClient = useQueryClient()
  /** "receipt" = compact 80 mm POS receipt; "a4" = full invoice. Both print with the browser (Save as PDF works too). */
  const [layout, setLayout] = useState<'a4' | 'receipt'>(params.get('receipt') === '1' ? 'receipt' : 'a4')
  const collect = params.get('collect') === 'upi' ? 'upi' : 'cash'
  const balance = useQuery({ queryKey: ['invoices', 'balance', invoiceId], queryFn: () => api.sales.getBalance(invoiceId) })
  const [cancelOpen, setCancelOpen] = useState(false)
  const [reason, setReason] = useState('')

  const invoice = useQuery({ queryKey: ['invoices', 'detail', invoiceId], queryFn: () => api.sales.getInvoice(invoiceId) })
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api.settings.get() })
  const payments = useQuery({
    queryKey: ['payments', 'invoice', invoiceId],
    queryFn: () => api.payments.list({ invoiceId }),
    enabled: can('payments.record') || can('credit.view'),
  })

  const cancel = useMutation({
    mutationFn: () => api.sales.cancelInvoice(invoiceId, reason),
    onSuccess: async () => {
      toast.success('Invoice cancelled and stock restored')
      setCancelOpen(false)
      await Promise.all(['invoices', 'inventory', 'catalog', 'dashboard', 'credit', 'customers'].map((k) => queryClient.invalidateQueries({ queryKey: [k] })))
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  return (
    <RequirePermission anyOf={['sales.view', 'credit.view']}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Button asChild variant="ghost" size="sm">
          <Link to="/invoices">
            <ArrowLeft /> Invoices
          </Link>
        </Button>
        <div className="flex gap-2">
          {invoice.data?.status === 'issued' && invoice.data.customerId && (can('payments.record')) && (
            <Button asChild variant="outline" size="sm">
              <Link to="/payments">Record payment</Link>
            </Button>
          )}
          {invoice.data?.status === 'issued' && can('sales.cancel') && (
            <Button variant="outline" size="sm" onClick={() => setCancelOpen(true)}>
              <Ban /> Cancel invoice
            </Button>
          )}
          <div className="inline-flex rounded-md border p-0.5" role="group" aria-label="Print layout">
            <Button size="sm" variant={layout === 'a4' ? 'default' : 'ghost'} onClick={() => setLayout('a4')}>
              <FileText /> A4 invoice
            </Button>
            <Button size="sm" variant={layout === 'receipt' ? 'default' : 'ghost'} onClick={() => setLayout('receipt')}>
              <Receipt /> POS receipt
            </Button>
          </div>
          <Button size="sm" onClick={() => window.print()} disabled={!invoice.data}>
            <Printer /> Print / PDF
          </Button>
        </div>
      </div>
      <QueryState isLoading={invoice.isLoading || settings.isLoading} error={invoice.error ?? settings.error} onRetry={() => void invoice.refetch()}>
        {invoice.data && (
          <>
            <div className="print:hidden">
              <PageHeader title={`Invoice ${invoice.data.invoiceNumber}`} description={`${invoice.data.customerName} · ${formatDate(invoice.data.invoiceDate)}`} />
            </div>
            {can('payments.record') && payments.data && (
              <CollectPaymentPanel invoice={invoice.data} payments={payments.data} initialMethod={collect} />
            )}
            {layout === 'receipt' ? (
              <>
                {/* 80 mm roll paper when printing the compact receipt. */}
                <style>{'@media print { @page { size: 80mm auto; margin: 2mm; } }'}</style>
                <PosReceipt
                  invoice={invoice.data}
                  settings={settings.data ?? null}
                  payments={payments.data ?? []}
                  outstanding={balance.data?.outstanding ?? invoice.data.grandTotal}
                  devPreview={isPreview}
                />
              </>
            ) : (
              <InvoiceDocumentLazy invoiceId={invoiceId} />
            )}
            {payments.data && payments.data.length > 0 && (
              <Card className="mt-4 print:hidden">
                <CardContent>
                  <h3 className="mb-2 font-medium">Payments</h3>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Date</TableHead>
                        <TableHead>Method</TableHead>
                        <TableHead>Reference</TableHead>
                        <TableHead className="text-right">Amount</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {payments.data.map((p) => (
                        <TableRow key={p.id}>
                          <TableCell>{formatDate(p.paymentDate)}</TableCell>
                          <TableCell className="uppercase">{p.method.replace('_', ' ')}</TableCell>
                          <TableCell>{p.reference ?? '—'}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatCurrency(p.amount)}</TableCell>
                          <TableCell>
                            {p.status === 'confirmed' ? <Badge variant="secondary">Verified</Badge> : p.status === 'rejected' ? <Badge variant="destructive">Rejected</Badge> : <Badge variant="outline">Pending verification</Badge>}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            )}
          </>
        )}
      </QueryState>
      {isPreview && <p className="mt-2 text-center text-xs text-muted-foreground print:hidden">Development preview — sample invoice, not a valid tax invoice.</p>}

      <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel invoice</DialogTitle>
            <DialogDescription>
              Cancelling restores the stock (rolls and pieces) and reverses the customer ledger entry. Invoices with allocated payments must
              have those reversed first. The invoice number is kept (marked cancelled) so the numbering stays continuous.
            </DialogDescription>
          </DialogHeader>
          <Textarea aria-label="Cancellation reason" placeholder="Reason (required)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setCancelOpen(false)}>Keep invoice</Button>
            <Button variant="destructive" disabled={!reason.trim() || cancel.isPending} onClick={() => cancel.mutate()}>
              Cancel invoice
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </RequirePermission>
  )
}

/** Renders the saved invoice document (re-uses cached queries). */
function InvoiceDocumentLazy({ invoiceId }: { invoiceId: string }) {
  const api = useApi()
  const { can, isPreview } = useAuth()
  const invoice = useQuery({ queryKey: ['invoices', 'detail', invoiceId], queryFn: () => api.sales.getInvoice(invoiceId) })
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api.settings.get() })
  const payments = useQuery({
    queryKey: ['payments', 'invoice', invoiceId],
    queryFn: () => api.payments.list({ invoiceId }),
    enabled: can('payments.record') || can('credit.view'),
  })
  if (!invoice.data) return null
  return <InvoiceDocument invoice={invoice.data} settings={settings.data ?? null} mode="saved" payments={payments.data ?? []} devPreview={isPreview} />
}
