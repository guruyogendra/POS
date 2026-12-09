import { useMutation, useQuery } from '@tanstack/react-query'
import { ArrowRight } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { FormField } from '@/components/common/FormField'
import { NativeSelect } from '@/components/common/NativeSelect'
import { QueryState } from '@/components/common/QueryState'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useApi } from '@/data/api-context'
import { errorMessage } from '@/data/errors'
import { formatStock } from '@/lib/format'

import { inventoryKeys, piecesError, useActiveMyLocations, useInvalidateStock } from './queries'
import { locationLabel } from './channels'
import { FormError, RollStatusBadge } from './ui'

export function TransferDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">{open && <TransferForm onClose={() => onOpenChange(false)} />}</DialogContent>
    </Dialog>
  )
}

function TransferForm({ onClose }: { onClose: () => void }) {
  const api = useApi()
  const invalidate = useInvalidateStock()
  const warehouses = useActiveMyLocations()
  const [fromId, setFromId] = useState('')
  const [toId, setToId] = useState('')
  const [rollSearch, setRollSearch] = useState('')
  const [rollIds, setRollIds] = useState<Set<string>>(new Set())
  const [pieceQty, setPieceQty] = useState<Record<string, string>>({})
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)

  const rollFilters = { warehouseId: fromId, statuses: ['available' as const, 'remnant' as const], limit: 500 }
  const rolls = useQuery({
    queryKey: inventoryKeys.rolls(rollFilters),
    queryFn: () => api.inventory.listRolls(rollFilters),
    enabled: !!fromId,
  })
  const levels = useQuery({
    queryKey: inventoryKeys.stockLevels(fromId),
    queryFn: () => api.inventory.stockLevels(fromId),
    enabled: !!fromId,
  })
  const pieces = (levels.data ?? []).filter((l) => l.uom === 'piece' && l.quantity > 0)
  const term = rollSearch.trim().toLowerCase()
  const visibleRolls = (rolls.data ?? []).filter(
    (r) => !term || r.rollCode.toLowerCase().includes(term) || r.sku.toLowerCase().includes(term) || r.productName.toLowerCase().includes(term),
  )

  const changeFrom = (id: string) => {
    setFromId(id)
    setRollIds(new Set())
    setPieceQty({})
    if (id && id === toId) setToId('')
  }
  const toggleRoll = (id: string) =>
    setRollIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const pieceErrors: Record<string, string> = {}
  for (const p of pieces) {
    const v = pieceQty[p.variantId]?.trim() ?? ''
    if (!v) continue
    const err = piecesError(v)
    if (err) pieceErrors[p.variantId] = err
    else if (Number(v) > p.quantity) pieceErrors[p.variantId] = `Only ${formatStock(p.quantity, 'piece')} available`
  }
  const pieceItems = pieces
    .filter((p) => (pieceQty[p.variantId]?.trim() ?? '') !== '' && !pieceErrors[p.variantId])
    .map((p) => ({ variantId: p.variantId, quantity: Number(pieceQty[p.variantId]!.trim()) }))
  const selectedMeters = (rolls.data ?? []).filter((r) => rollIds.has(r.id)).reduce((s, r) => s + r.remainingLength, 0)

  const mutation = useMutation({
    mutationFn: () => api.inventory.transfer({ fromWarehouseId: fromId, toWarehouseId: toId, rollIds: [...rollIds], pieceItems, notes: notes || null }),
    onSuccess: async () => {
      toast.success(`Transferred ${rollIds.size} roll(s) and ${pieceItems.length} piece item(s)`)
      await invalidate()
      onClose()
    },
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!fromId || !toId) return setError('Choose both locations')
    if (fromId === toId) return setError('Source and destination must differ')
    if (Object.keys(pieceErrors).length) return setError('Fix the piece quantities')
    if (rollIds.size === 0 && pieceItems.length === 0) return setError('Select at least one roll or piece item')
    mutation.mutate()
  }

  return (
    <form onSubmit={submit} noValidate className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Direct transfer (immediate)</DialogTitle>
        <DialogDescription>
          Moves rolls and piece stock between locations right now, without the request → approve → dispatch → receive workflow. For
          monthly replenishment use a transfer request instead.
        </DialogDescription>
      </DialogHeader>
      <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto_1fr]">
        <FormField label="From location" htmlFor="tr-from">
          <NativeSelect id="tr-from" value={fromId} onChange={(e) => changeFrom(e.target.value)}>
            <option value="">Select…</option>
            {warehouses.data?.map((w) => (
              <option key={w.id} value={w.id}>
                {locationLabel(w)}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <ArrowRight className="mb-2.5 hidden size-4 text-muted-foreground sm:block" aria-hidden />
        <FormField label="To location" htmlFor="tr-to">
          <NativeSelect id="tr-to" value={toId} onChange={(e) => setToId(e.target.value)}>
            <option value="">Select…</option>
            {warehouses.data
              ?.filter((w) => w.id !== fromId)
              .map((w) => (
                <option key={w.id} value={w.id}>
                  {locationLabel(w)}
                </option>
              ))}
          </NativeSelect>
        </FormField>
      </div>

      {fromId && (
        <>
          <section className="grid gap-2" aria-labelledby="tr-rolls-heading">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="tr-rolls-heading" className="text-sm font-medium">
                Rolls <span className="font-normal text-muted-foreground">({rollIds.size} selected · {formatStock(selectedMeters, 'meter')})</span>
              </h3>
              <Input
                className="h-8 w-48"
                placeholder="Filter rolls"
                aria-label="Filter rolls"
                value={rollSearch}
                onChange={(e) => setRollSearch(e.target.value)}
              />
            </div>
            <QueryState isLoading={rolls.isLoading} error={rolls.error}>
              {visibleRolls.length === 0 ? (
                <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">No available rolls at this location.</p>
              ) : (
                <ul className="max-h-56 divide-y overflow-y-auto rounded-md border">
                  {visibleRolls.map((r) => (
                    <li key={r.id}>
                      <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted/50">
                        <input type="checkbox" checked={rollIds.has(r.id)} onChange={() => toggleRoll(r.id)} aria-label={`Transfer roll ${r.rollCode}`} />
                        <span className="font-mono">{r.rollCode}</span>
                        <span className="min-w-0 flex-1 truncate text-muted-foreground">
                          {r.productName} · {r.sku}
                        </span>
                        <span className="tabular-nums">{formatStock(r.remainingLength, 'meter')}</span>
                        <RollStatusBadge status={r.status} />
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </QueryState>
          </section>

          <section className="grid gap-2" aria-labelledby="tr-pieces-heading">
            <h3 id="tr-pieces-heading" className="text-sm font-medium">
              Piece items
            </h3>
            <QueryState isLoading={levels.isLoading} error={levels.error}>
              {pieces.length === 0 ? (
                <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">No piece stock at this location.</p>
              ) : (
                <ul className="max-h-56 divide-y overflow-y-auto rounded-md border">
                  {pieces.map((p) => (
                    <li key={p.variantId} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                      <span className="min-w-0 flex-1">
                        {p.productName} <span className="text-muted-foreground">· {p.sku}</span>
                        <span className="block text-xs text-muted-foreground">Available {formatStock(p.quantity, 'piece')}</span>
                      </span>
                      <div className="grid gap-1">
                        <Input
                          className="h-8 w-24 text-right"
                          inputMode="numeric"
                          placeholder="0"
                          aria-label={`Quantity of ${p.sku} to transfer`}
                          aria-invalid={!!pieceErrors[p.variantId]}
                          value={pieceQty[p.variantId] ?? ''}
                          onChange={(e) => setPieceQty((q) => ({ ...q, [p.variantId]: e.target.value }))}
                        />
                        {pieceErrors[p.variantId] && <span className="text-xs text-destructive">{pieceErrors[p.variantId]}</span>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </QueryState>
          </section>
        </>
      )}

      <FormField label="Notes (optional)" htmlFor="tr-notes">
        <Textarea id="tr-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </FormField>
      <FormError message={error ?? (mutation.error ? errorMessage(mutation.error) : null)} />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={mutation.isPending}>
          Transfer now
        </Button>
      </DialogFooter>
    </form>
  )
}
