import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'

import { FormField } from '@/components/common/FormField'
import { NativeSelect } from '@/components/common/NativeSelect'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useApi } from '@/data/api-context'
import { errorMessage } from '@/data/errors'
import type { LocationType, StockLevel } from '@/data/models'
import { formatStock } from '@/lib/format'

import { piecesError, useActiveMyLocations, useInvalidateStock } from './queries'
import { locationLabel } from './channels'
import { FormError } from './ui'
import { VariantPicker } from './VariantPicker'

const receiveSchema = z
  .object({
    variantId: z.string().min(1, { error: 'Choose a product' }),
    warehouseId: z.string().min(1, { error: 'Choose a location' }),
    quantity: z.string(),
    reference: z.string().trim().max(100, { error: 'At most 100 characters' }),
  })
  .superRefine((v, ctx) => {
    const err = piecesError(v.quantity)
    if (err) ctx.addIssue({ code: 'custom', path: ['quantity'], message: err })
  })
type ReceiveValues = z.infer<typeof receiveSchema>

export function ReceivePiecesDialog({
  open,
  onOpenChange,
  locationType,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Only offer locations of this type (retail / warehouse inventory pages). */
  locationType?: LocationType
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">{open && <ReceivePiecesForm locationType={locationType} onClose={() => onOpenChange(false)} />}</DialogContent>
    </Dialog>
  )
}

function ReceivePiecesForm({ locationType, onClose }: { locationType?: LocationType; onClose: () => void }) {
  const api = useApi()
  const invalidate = useInvalidateStock()
  const warehouses = useActiveMyLocations(locationType)
  const form = useForm<ReceiveValues>({
    resolver: zodResolver(receiveSchema),
    defaultValues: { variantId: '', warehouseId: '', quantity: '', reference: '' },
  })
  const errors = form.formState.errors
  const mutation = useMutation({
    mutationFn: (v: ReceiveValues) => api.inventory.receivePieces(v.variantId, v.warehouseId, Number(v.quantity.trim()), v.reference || null),
    onSuccess: async (_r, v) => {
      toast.success(`${formatStock(Number(v.quantity), 'piece')} received`)
      await invalidate()
      onClose()
    },
  })
  return (
    <form onSubmit={form.handleSubmit((v) => mutation.mutate(v))} noValidate className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Receive pieces</DialogTitle>
        <DialogDescription>Add stock for items counted in pieces (towels, readymades, etc.).</DialogDescription>
      </DialogHeader>
      <FormField label="Product (piece-based)" htmlFor="rp-variant" error={errors.variantId?.message}>
        <Controller
          control={form.control}
          name="variantId"
          render={({ field }) => (
            <VariantPicker id="rp-variant" uom="piece" value={field.value} invalid={!!errors.variantId} onChange={(i) => field.onChange(i?.variantId ?? '')} />
          )}
        />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Location" htmlFor="rp-warehouse" error={errors.warehouseId?.message}>
          <NativeSelect id="rp-warehouse" aria-invalid={!!errors.warehouseId} {...form.register('warehouseId')}>
            <option value="">Select…</option>
            {warehouses.data?.map((w) => (
              <option key={w.id} value={w.id}>
                {locationLabel(w)}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label="Quantity (pcs)" htmlFor="rp-quantity" error={errors.quantity?.message}>
          <Input id="rp-quantity" inputMode="numeric" autoComplete="off" aria-invalid={!!errors.quantity} {...form.register('quantity')} />
        </FormField>
      </div>
      <FormField label="Reference (optional)" htmlFor="rp-ref" hint="e.g. supplier bill or delivery challan number" error={errors.reference?.message}>
        <Input id="rp-ref" autoComplete="off" {...form.register('reference')} />
      </FormField>
      <FormError message={mutation.error ? errorMessage(mutation.error) : null} />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={mutation.isPending}>
          Receive pieces
        </Button>
      </DialogFooter>
    </form>
  )
}

const adjustSchema = z.object({
  counted: z.string(),
  reason: z.string().trim().min(3, { error: 'Give a reason (at least 3 characters)' }).max(500),
})
type AdjustValues = z.infer<typeof adjustSchema>

/** Stock take for a piece item in one warehouse: set the counted quantity. */
export function AdjustPieceDialog({ level, onClose }: { level: StockLevel | null; onClose: () => void }) {
  return (
    <Dialog open={level !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        {level && <AdjustPieceForm key={`${level.variantId}:${level.warehouseId}`} level={level} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

function AdjustPieceForm({ level, onClose }: { level: StockLevel; onClose: () => void }) {
  const api = useApi()
  const invalidate = useInvalidateStock()
  const form = useForm<AdjustValues>({
    resolver: zodResolver(
      adjustSchema.superRefine((v, ctx) => {
        const err = piecesError(v.counted, { allowZero: true })
        if (err) ctx.addIssue({ code: 'custom', path: ['counted'], message: err })
        else if (Number(v.counted.trim()) === level.quantity)
          ctx.addIssue({ code: 'custom', path: ['counted'], message: 'This is the current quantity' })
      }),
    ),
    defaultValues: { counted: String(level.quantity), reason: '' },
  })
  const errors = form.formState.errors
  const counted = useWatch({ control: form.control, name: 'counted' })
  const diff = piecesError(counted, { allowZero: true }) ? null : Number(counted.trim()) - level.quantity
  const mutation = useMutation({
    mutationFn: (v: AdjustValues) => api.inventory.adjustPieceStock(level.variantId, level.warehouseId, Number(v.counted.trim()), v.reason.trim()),
    onSuccess: async () => {
      toast.success(`Stock count for ${level.sku} updated`)
      await invalidate()
      onClose()
    },
  })
  return (
    <form onSubmit={form.handleSubmit((v) => mutation.mutate(v))} noValidate className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Adjust count</DialogTitle>
        <DialogDescription>
          {level.productName} · {level.sku} · {level.warehouseName}
        </DialogDescription>
      </DialogHeader>
      <p className="text-sm">
        System quantity: <strong className="tabular-nums">{formatStock(level.quantity, 'piece')}</strong>
      </p>
      <FormField label="Counted quantity (pcs)" htmlFor="ap-counted" error={errors.counted?.message}>
        <Input id="ap-counted" inputMode="numeric" autoComplete="off" aria-invalid={!!errors.counted} {...form.register('counted')} />
      </FormField>
      {diff !== null && diff !== 0 && (
        <p className="text-sm" data-testid="piece-diff">
          Difference:{' '}
          <strong className={diff > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-destructive'}>
            {diff > 0 ? '+' : '−'}
            {formatStock(Math.abs(diff), 'piece')}
          </strong>
        </p>
      )}
      <FormField label="Reason" htmlFor="ap-reason" error={errors.reason?.message}>
        <Textarea id="ap-reason" rows={2} aria-invalid={!!errors.reason} {...form.register('reason')} />
      </FormField>
      <FormError message={mutation.error ? errorMessage(mutation.error) : null} />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={mutation.isPending}>
          Save count
        </Button>
      </DialogFooter>
    </form>
  )
}
