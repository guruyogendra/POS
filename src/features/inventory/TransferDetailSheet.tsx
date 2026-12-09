import { useMutation, useQuery } from '@tanstack/react-query'
import { ArrowRight, Check, CircleDashed, PackageCheck, Truck, X } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { EmptyState, QueryState } from '@/components/common/QueryState'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { useApi } from '@/data/api-context'
import { errorMessage } from '@/data/errors'
import { useAuth } from '@/features/auth/use-auth'
import { formatDate, formatDateTime, formatStock } from '@/lib/format'
import { cn } from '@/lib/utils'

import { inventoryKeys, useInvalidateStock, useMyLocations } from './queries'
import { hasAnyAction, transferActions, transferTimeline } from './transfers'
import { LocationCell, TransferStatusBadge } from './ui'

type Action = 'approve' | 'reject' | 'dispatch' | 'receive' | 'cancel'

const DONE_MESSAGES: Record<Action, string> = {
  approve: 'Transfer approved',
  reject: 'Transfer rejected',
  dispatch: 'Transfer dispatched — stock is in transit',
  receive: 'Transfer received — stock added at the destination',
  cancel: 'Transfer cancelled',
}

export function TransferDetailSheet({ transferId, onClose }: { transferId: string | null; onClose: () => void }) {
  return (
    <Sheet open={transferId !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">{transferId && <TransferDetail key={transferId} transferId={transferId} />}</SheetContent>
    </Sheet>
  )
}

function TransferDetail({ transferId }: { transferId: string }) {
  const api = useApi()
  const { can } = useAuth()
  const invalidate = useInvalidateStock()
  const locations = useMyLocations()
  const q = useQuery({ queryKey: inventoryKeys.transfer(transferId), queryFn: () => api.transfers.get(transferId) })
  const [reasonFor, setReasonFor] = useState<'reject' | 'cancel' | null>(null)
  const [reason, setReason] = useState('')

  const mutation = useMutation({
    mutationFn: async ({ action, reason }: { action: Action; reason?: string }) => {
      switch (action) {
        case 'approve':
          return api.transfers.approve(transferId)
        case 'dispatch':
          return api.transfers.dispatch(transferId)
        case 'receive':
          return api.transfers.receive(transferId)
        case 'reject':
          return api.transfers.reject(transferId, reason ?? '')
        case 'cancel':
          return api.transfers.cancel(transferId, reason ?? '')
      }
    },
    onSuccess: async (_r, { action }) => {
      toast.success(DONE_MESSAGES[action])
      setReasonFor(null)
      setReason('')
      await invalidate()
    },
    // Server messages (insufficient stock, no access, wrong status…) are shown verbatim.
    onError: async (e) => {
      toast.error(errorMessage(e))
      await invalidate()
    },
  })
  const run = (action: Action, r?: string) => {
    if (mutation.isPending) return
    mutation.mutate({ action, reason: r })
  }

  const t = q.data?.transfer
  const items = q.data?.items ?? []
  const actions = t
    ? transferActions(t, {
        canApprove: can('transfers.approve'),
        canTransfer: can('inventory.transfer'),
        accessibleIds: locations.data ? new Set(locations.data.map((l) => l.id)) : undefined,
      })
    : null
  const busy = mutation.isPending

  return (
    <>
      <SheetHeader>
        <SheetTitle>
          Transfer <span className="font-mono">{t?.transferNumber ?? '…'}</span>
        </SheetTitle>
        <SheetDescription>{t ? `Transfer date ${formatDate(t.transferDate)}` : 'Loading…'}</SheetDescription>
      </SheetHeader>
      <div className="grid gap-5 px-4 pb-6">
        <QueryState isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
          {t && (
            <>
              <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="transfer-route">
                <LocationCell name={t.fromName} type={t.fromType} />
                <ArrowRight className="size-4 text-muted-foreground" aria-hidden />
                <LocationCell name={t.toName} type={t.toType} />
                <span className="ml-auto">
                  <TransferStatusBadge status={t.status} />
                </span>
              </div>
              {t.notes && <p className="rounded-md bg-muted/50 p-2 text-sm">Notes: {t.notes}</p>}

              <section aria-labelledby="tr-items-h" className="grid gap-2">
                <h3 id="tr-items-h" className="text-sm font-medium">
                  Items{' '}
                  <span className="font-normal text-muted-foreground">
                    ({t.itemCount} · {formatStock(t.totalMeters, 'meter')} · {formatStock(t.totalPieces, 'piece')})
                  </span>
                </h3>
                {items.length === 0 ? (
                  <EmptyState title="No items" />
                ) : (
                  <div className="rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Product</TableHead>
                          <TableHead>Roll</TableHead>
                          <TableHead className="text-right">Quantity</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {items.map((i) => (
                          <TableRow key={i.id} data-sku={i.sku}>
                            <TableCell>
                              <div>{i.productName}</div>
                              <div className="font-mono text-xs text-muted-foreground">{i.sku}</div>
                            </TableCell>
                            <TableCell className="font-mono text-xs">{i.rollCode ?? '—'}</TableCell>
                            <TableCell className="text-right tabular-nums">{formatStock(i.quantity, i.uom)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </section>

              <section aria-labelledby="tr-history-h" className="grid gap-2">
                <h3 id="tr-history-h" className="text-sm font-medium">
                  History
                </h3>
                <ol className="grid gap-2" data-testid="transfer-timeline">
                  {transferTimeline(t).map((s) => (
                    <li
                      key={s.key}
                      data-step={s.key}
                      data-done={s.done}
                      className={cn('flex items-start gap-3 rounded-md border p-2 text-sm', !s.done && 'border-dashed text-muted-foreground')}
                    >
                      {s.done ? (
                        <Check className={cn('mt-0.5 size-4', s.key === 'rejected' || s.key === 'cancelled' ? 'text-destructive' : 'text-emerald-600')} aria-hidden />
                      ) : (
                        <CircleDashed className="mt-0.5 size-4" aria-hidden />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="font-medium">{s.label}</div>
                        {s.done ? (
                          <div className="text-xs text-muted-foreground">
                            {s.by ? `by ${s.by}` : null}
                            {s.by && s.at ? ' · ' : null}
                            {s.at ? formatDateTime(s.at) : null}
                          </div>
                        ) : (
                          <div className="text-xs">Pending</div>
                        )}
                        {s.note && <div className="mt-1 text-xs">Reason: {s.note}</div>}
                      </div>
                    </li>
                  ))}
                </ol>
              </section>

              {actions && hasAnyAction(actions) && (
                <section aria-label="Transfer actions" className="grid gap-3 border-t pt-4">
                  {reasonFor ? (
                    <form
                      className="grid gap-2"
                      onSubmit={(e) => {
                        e.preventDefault()
                        if (reason.trim()) run(reasonFor, reason.trim())
                      }}
                    >
                      <label htmlFor="tr-reason" className="text-sm font-medium">
                        Reason for {reasonFor === 'reject' ? 'rejecting' : 'cancelling'}
                      </label>
                      <Textarea id="tr-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
                      <div className="flex justify-end gap-2">
                        <Button type="button" variant="outline" onClick={() => setReasonFor(null)} disabled={busy}>
                          Back
                        </Button>
                        <Button type="submit" variant="destructive" disabled={busy || !reason.trim()}>
                          {reasonFor === 'reject' ? 'Reject transfer' : 'Cancel transfer'}
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <div className="flex flex-wrap justify-end gap-2">
                      {actions.cancel && (
                        <Button variant="ghost" disabled={busy} onClick={() => setReasonFor('cancel')}>
                          Cancel request
                        </Button>
                      )}
                      {actions.reject && (
                        <Button variant="outline" disabled={busy} onClick={() => setReasonFor('reject')}>
                          <X aria-hidden /> Reject
                        </Button>
                      )}
                      {actions.approve && (
                        <Button disabled={busy} onClick={() => run('approve')}>
                          <Check aria-hidden /> Approve
                        </Button>
                      )}
                      {actions.dispatch && (
                        <Button disabled={busy} onClick={() => run('dispatch')}>
                          <Truck aria-hidden /> Dispatch
                        </Button>
                      )}
                      {actions.receive && (
                        <Button disabled={busy} onClick={() => run('receive')}>
                          <PackageCheck aria-hidden /> Receive
                        </Button>
                      )}
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </QueryState>
      </div>
    </>
  )
}
