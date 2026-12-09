import { useMutation, useQuery } from '@tanstack/react-query'
import { ArrowRight, TriangleAlert, X } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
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
import type { CatalogItem, TransferRequestInput } from '@/data/models'
import { todayInIndia } from '@/domain/dates'
import { formatStock } from '@/lib/format'

import { locationLabel } from './channels'
import { inventoryKeys, piecesError, useActiveMyLocations, useInvalidateStock } from './queries'
import { isUsualDirection, type DraftPieceItem } from './transfers'
import { FormError, RollStatusBadge } from './ui'
import { VariantPicker } from './VariantPicker'

export interface TransferRequestPrefill {
  fromWarehouseId?: string
  toWarehouseId?: string
  items?: DraftPieceItem[]
  notes?: string
}

/** Opens with `prefill` (null = closed). A fresh request key is generated every time the form opens. */
export function TransferRequestDialog({
  prefill,
  onClose,
  onCreated,
}: {
  prefill: TransferRequestPrefill | null
  onClose: () => void
  onCreated?: (transferId: string) => void
}) {
  return (
    <Dialog open={prefill !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        {prefill && <RequestForm prefill={prefill} onClose={onClose} onCreated={onCreated} />}
      </DialogContent>
    </Dialog>
  )
}

function RequestForm({
  prefill,
  onClose,
  onCreated,
}: {
  prefill: TransferRequestPrefill
  onClose: () => void
  onCreated?: (transferId: string) => void
}) {
  const api = useApi()
  const invalidate = useInvalidateStock()
  const locations = useActiveMyLocations()
  // Idempotency: one key per opened form, so a double submit returns the same transfer.
  const [requestKey] = useState(() => crypto.randomUUID())
  const submitted = useRef(false)
  const [fromId, setFromId] = useState(prefill.fromWarehouseId ?? '')
  const [toId, setToId] = useState(prefill.toWarehouseId ?? '')
  const [date, setDate] = useState(() => todayInIndia())
  const [notes, setNotes] = useState(prefill.notes ?? '')
  const [pieces, setPieces] = useState<DraftPieceItem[]>(prefill.items ?? [])
  const [pickerKey, setPickerKey] = useState(0)
  const [rollIds, setRollIds] = useState<Set<string>>(new Set())
  const [rollSearch, setRollSearch] = useState('')
  const [error, setError] = useState<string | null>(null)

  const from = locations.data?.find((w) => w.id === fromId)
  const to = locations.data?.find((w) => w.id === toId)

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
  const available = new Map((levels.data ?? []).filter((l) => l.uom === 'piece').map((l) => [l.variantId, l.quantity]))
  const term = rollSearch.trim().toLowerCase()
  const visibleRolls = (rolls.data ?? []).filter(
    (r) => !term || r.rollCode.toLowerCase().includes(term) || r.sku.toLowerCase().includes(term) || r.productName.toLowerCase().includes(term),
  )
  const selectedRolls = (rolls.data ?? []).filter((r) => rollIds.has(r.id))
  const selectedMeters = selectedRolls.reduce((s, r) => s + r.remainingLength, 0)

  const pieceErrors = new Map<string, string>()
  for (const p of pieces) {
    const err = piecesError(p.quantity)
    if (err) pieceErrors.set(p.variantId, err)
  }

  const addPiece = (item: CatalogItem | null) => {
    if (!item) return
    setPieces((prev) =>
      prev.some((p) => p.variantId === item.variantId)
        ? prev
        : [...prev, { variantId: item.variantId, sku: item.sku, productName: item.productName, quantity: '' }],
    )
    setPickerKey((k) => k + 1)
  }
  const setQty = (variantId: string, quantity: string) => setPieces((prev) => prev.map((p) => (p.variantId === variantId ? { ...p, quantity } : p)))
  const removePiece = (variantId: string) => setPieces((prev) => prev.filter((p) => p.variantId !== variantId))
  const toggleRoll = (id: string) =>
    setRollIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const changeFrom = (id: string) => {
    setFromId(id)
    setRollIds(new Set()) // rolls belong to the old source
    if (id && id === toId) setToId('')
  }

  const mutation = useMutation({
    mutationFn: (input: TransferRequestInput) => api.transfers.request(input),
    onSuccess: async (id) => {
      toast.success('Transfer request created — waiting for approval')
      await invalidate()
      onClose()
      onCreated?.(id)
    },
    onError: (e) => {
      submitted.current = false
      toast.error(errorMessage(e))
    },
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (mutation.isPending || submitted.current) return
    setError(null)
    if (!fromId || !toId) return setError('Choose both locations')
    if (fromId === toId) return setError('Source and destination must differ')
    if (pieceErrors.size) return setError('Fix the piece quantities')
    if (!date) return setError('Choose a transfer date')
    if (rollIds.size === 0 && pieces.length === 0) return setError('Add at least one roll or piece item')
    submitted.current = true
    mutation.mutate({
      fromWarehouseId: fromId,
      toWarehouseId: toId,
      transferDate: date,
      notes: notes.trim() || null,
      requestKey,
      items: [
        ...selectedRolls.map((r) => ({ variantId: r.variantId, rollId: r.id })),
        ...pieces.map((p) => ({ variantId: p.variantId, quantity: Number(p.quantity.trim()) })),
      ],
    })
  }

  return (
    <form onSubmit={submit} noValidate className="grid gap-4">
      <DialogHeader>
        <DialogTitle>New transfer request</DialogTitle>
        <DialogDescription>
          Request stock to move between locations. It must be approved, then dispatched at the source and received at the destination.
        </DialogDescription>
      </DialogHeader>
      <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto_1fr]">
        <FormField label="From location" htmlFor="trq-from">
          <NativeSelect id="trq-from" value={fromId} onChange={(e) => changeFrom(e.target.value)}>
            <option value="">Select…</option>
            {locations.data?.map((w) => (
              <option key={w.id} value={w.id}>
                {locationLabel(w)}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <ArrowRight className="mb-2.5 hidden size-4 text-muted-foreground sm:block" aria-hidden />
        <FormField label="To location" htmlFor="trq-to">
          <NativeSelect id="trq-to" value={toId} onChange={(e) => setToId(e.target.value)}>
            <option value="">Select…</option>
            {locations.data
              ?.filter((w) => w.id !== fromId)
              .map((w) => (
                <option key={w.id} value={w.id}>
                  {locationLabel(w)}
                </option>
              ))}
          </NativeSelect>
        </FormField>
      </div>
      {from && to && !isUsualDirection(from.locationType, to.locationType) && (
        <p role="status" className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-100">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          Replenishment normally goes from a warehouse to a retail shop. This request is {from.locationType === 'retail' ? 'from a retail shop' : 'from a warehouse'} to{' '}
          {to.locationType === 'retail' ? 'a retail shop' : 'a warehouse'} — you can still submit it.
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="Transfer date" htmlFor="trq-date">
          <Input id="trq-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </FormField>
      </div>

      <section className="grid gap-2" aria-labelledby="trq-pieces-heading">
        <h3 id="trq-pieces-heading" className="text-sm font-medium">
          Piece items <span className="font-normal text-muted-foreground">({pieces.length})</span>
        </h3>
        <FormField label="Add a piece item" htmlFor="trq-variant" hint="Pick a product to add it to the list, then enter the quantity.">
          <VariantPicker key={pickerKey} id="trq-variant" uom="piece" value="" onChange={addPiece} />
        </FormField>
        {pieces.length > 0 && (
          <ul className="divide-y rounded-md border" aria-label="Piece items to transfer">
            {pieces.map((p) => {
              const avail = available.get(p.variantId) ?? 0
              const err = pieceErrors.get(p.variantId)
              const over = !err && fromId && !levels.isLoading && Number(p.quantity) > avail
              return (
                <li key={p.variantId} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm" data-sku={p.sku}>
                  <span className="min-w-0 flex-1">
                    {p.productName} <span className="font-mono text-muted-foreground">· {p.sku}</span>
                    <span className="block text-xs text-muted-foreground">
                      {fromId ? <>Available at source: {formatStock(avail, 'piece')}</> : 'Choose the source to see availability'}
                    </span>
                    {over && <span className="block text-xs text-amber-700 dark:text-amber-300">More than is in stock now — dispatch will fail unless stock arrives first.</span>}
                  </span>
                  <div className="grid gap-1">
                    <Input
                      className="h-8 w-24 text-right"
                      inputMode="numeric"
                      placeholder="0"
                      aria-label={`Quantity of ${p.sku} to transfer`}
                      aria-invalid={!!err}
                      value={p.quantity}
                      onChange={(e) => setQty(p.variantId, e.target.value)}
                    />
                    {err && <span className="text-xs text-destructive">{err}</span>}
                  </div>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${p.sku}`} onClick={() => removePiece(p.variantId)}>
                    <X aria-hidden />
                  </Button>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section className="grid gap-2" aria-labelledby="trq-rolls-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="trq-rolls-heading" className="text-sm font-medium">
            Fabric rolls{' '}
            <span className="font-normal text-muted-foreground">
              ({rollIds.size} selected · {formatStock(selectedMeters, 'meter')})
            </span>
          </h3>
          {fromId && (
            <Input className="h-8 w-48" placeholder="Filter rolls" aria-label="Filter rolls" value={rollSearch} onChange={(e) => setRollSearch(e.target.value)} />
          )}
        </div>
        {!fromId ? (
          <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">Choose the source location to pick rolls. Rolls move whole.</p>
        ) : (
          <QueryState isLoading={rolls.isLoading} error={rolls.error}>
            {visibleRolls.length === 0 ? (
              <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">No available rolls at this location.</p>
            ) : (
              <ul className="max-h-56 divide-y overflow-y-auto rounded-md border">
                {visibleRolls.map((r) => (
                  <li key={r.id}>
                    <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted/50">
                      <input type="checkbox" checked={rollIds.has(r.id)} onChange={() => toggleRoll(r.id)} aria-label={`Request roll ${r.rollCode}`} />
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
        )}
      </section>

      <FormField label="Notes (optional)" htmlFor="trq-notes">
        <Textarea id="trq-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </FormField>
      <FormError message={error} />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={mutation.isPending}>
          {mutation.isPending ? 'Submitting…' : 'Submit request'}
        </Button>
      </DialogFooter>
    </form>
  )
}
