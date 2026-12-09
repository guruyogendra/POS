import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery } from '@tanstack/react-query'
import { CheckCircle2, Printer } from 'lucide-react'
import { useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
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
import type { LocationType } from '@/data/models'
import { useAuth } from '@/features/auth/use-auth'
import { formatStock } from '@/lib/format'

import { meterError, supplierKeys, useActiveMyLocations, useInvalidateStock } from './queries'
import { locationLabel } from './channels'
import { FormError } from './ui'
import { VariantPicker } from './VariantPicker'

const schema = z
  .object({
    variantId: z.string().min(1, { error: 'Choose a product' }),
    warehouseId: z.string().min(1, { error: 'Choose a location' }),
    length: z.string(),
    rollCode: z
      .string()
      .trim()
      .toUpperCase()
      .refine((v) => v === '' || /^[A-Z0-9-]{3,40}$/.test(v), { error: '3–40 characters: A–Z, 0–9 and -' }),
    supplierId: z.string(),
    purchaseReference: z.string().trim().max(100, { error: 'At most 100 characters' }),
    costPerMeter: z
      .string()
      .trim()
      .refine((v) => v === '' || (/^\d+(\.\d{1,2})?$/.test(v) && Number(v) >= 0), { error: 'Enter an amount in rupees (up to 2 decimals)' }),
    notes: z.string().trim().max(1000),
  })
  .superRefine((v, ctx) => {
    const err = meterError(v.length)
    if (err) ctx.addIssue({ code: 'custom', path: ['length'], message: err })
  })
type Values = z.input<typeof schema>
type Output = z.output<typeof schema>

const EMPTY: Values = { variantId: '', warehouseId: '', length: '', rollCode: '', supplierId: '', purchaseReference: '', costPerMeter: '', notes: '' }

export function ReceiveRollDialog({
  open,
  onOpenChange,
  onPrintLabel,
  locationType,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onPrintLabel: (rollCode: string) => void
  /** Only offer locations of this type (retail / warehouse inventory pages). */
  locationType?: LocationType
}) {
  const [received, setReceived] = useState<{ code: string; length: number } | null>(null)
  const close = () => {
    onOpenChange(false)
    setReceived(null)
  }
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
        {received ? (
          <div className="grid gap-4">
            <DialogHeader>
              <DialogTitle>Roll received</DialogTitle>
              <DialogDescription>Write this code on the roll or print a barcode label.</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col items-center gap-2 rounded-md border bg-muted/40 p-6 text-center">
              <CheckCircle2 className="size-8 text-emerald-600" aria-hidden />
              <p className="font-mono text-2xl font-semibold tracking-widest" data-testid="received-roll-code">
                {received.code}
              </p>
              <p className="text-sm text-muted-foreground">{formatStock(received.length, 'meter')}</p>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setReceived(null)}>
                Receive another
              </Button>
              <Button
                onClick={() => {
                  const code = received.code
                  close()
                  onPrintLabel(code)
                }}
              >
                <Printer aria-hidden /> Print label
              </Button>
            </DialogFooter>
          </div>
        ) : (
          open && <ReceiveRollForm locationType={locationType} onCancel={close} onReceived={(code, length) => setReceived({ code, length })} />
        )}
      </DialogContent>
    </Dialog>
  )
}

function ReceiveRollForm({
  locationType,
  onCancel,
  onReceived,
}: {
  locationType?: LocationType
  onCancel: () => void
  onReceived: (code: string, length: number) => void
}) {
  const api = useApi()
  const { can } = useAuth()
  const invalidate = useInvalidateStock()
  const warehouses = useActiveMyLocations(locationType)
  const suppliers = useQuery({
    queryKey: supplierKeys.list(''),
    queryFn: () => api.suppliers.list(),
    enabled: can('suppliers.view'),
  })
  const form = useForm<Values, unknown, Output>({ resolver: zodResolver(schema), defaultValues: EMPTY })
  const errors = form.formState.errors
  const mutation = useMutation({
    mutationFn: (v: Output) =>
      api.inventory.receiveRoll({
        variantId: v.variantId,
        warehouseId: v.warehouseId,
        lengthMeters: Number(v.length.trim()),
        rollCode: v.rollCode || null,
        supplierId: v.supplierId || null,
        purchaseReference: v.purchaseReference || null,
        costPerMeter: v.costPerMeter ? Number(v.costPerMeter) : null,
        notes: v.notes || null,
      }),
    onSuccess: async (code, v) => {
      toast.success(`Roll ${code} received`)
      await invalidate()
      onReceived(code, Number(v.length.trim()))
    },
  })

  return (
    <form onSubmit={form.handleSubmit((v) => mutation.mutate(v))} noValidate className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Receive roll</DialogTitle>
        <DialogDescription>Add a new fabric roll to stock. Leave the roll code blank to generate one.</DialogDescription>
      </DialogHeader>
      <FormField label="Fabric (meter-based product)" htmlFor="rr-variant" error={errors.variantId?.message}>
        <Controller
          control={form.control}
          name="variantId"
          render={({ field }) => (
            <VariantPicker id="rr-variant" uom="meter" value={field.value} invalid={!!errors.variantId} onChange={(i) => field.onChange(i?.variantId ?? '')} />
          )}
        />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Location" htmlFor="rr-warehouse" error={errors.warehouseId?.message}>
          <NativeSelect id="rr-warehouse" aria-invalid={!!errors.warehouseId} {...form.register('warehouseId')}>
            <option value="">Select…</option>
            {warehouses.data?.map((w) => (
              <option key={w.id} value={w.id}>
                {locationLabel(w)}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label="Length (m)" htmlFor="rr-length" error={errors.length?.message}>
          <Input id="rr-length" inputMode="decimal" autoComplete="off" aria-invalid={!!errors.length} {...form.register('length')} />
        </FormField>
        <FormField label="Roll code (optional)" htmlFor="rr-code" hint="Blank = auto-generated" error={errors.rollCode?.message}>
          <Input
            id="rr-code"
            className="font-mono uppercase"
            autoComplete="off"
            maxLength={40}
            aria-invalid={!!errors.rollCode}
            {...form.register('rollCode')}
          />
        </FormField>
        <FormField label="Supplier (optional)" htmlFor="rr-supplier">
          <NativeSelect id="rr-supplier" disabled={!can('suppliers.view')} {...form.register('supplierId')}>
            <option value="">{can('suppliers.view') ? 'None' : 'Not permitted'}</option>
            {suppliers.data
              ?.filter((s) => s.isActive)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.businessName ? `${s.name} (${s.businessName})` : s.name}
                </option>
              ))}
          </NativeSelect>
        </FormField>
        <FormField label="Purchase reference" htmlFor="rr-ref" error={errors.purchaseReference?.message}>
          <Input id="rr-ref" autoComplete="off" {...form.register('purchaseReference')} />
        </FormField>
        <FormField label="Cost per meter (₹)" htmlFor="rr-cost" error={errors.costPerMeter?.message}>
          <Input id="rr-cost" inputMode="decimal" autoComplete="off" aria-invalid={!!errors.costPerMeter} {...form.register('costPerMeter')} />
        </FormField>
      </div>
      <FormField label="Notes" htmlFor="rr-notes">
        <Textarea id="rr-notes" rows={2} {...form.register('notes')} />
      </FormField>
      <FormError message={mutation.error ? errorMessage(mutation.error) : null} />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={mutation.isPending}>
          Receive roll
        </Button>
      </DialogFooter>
    </form>
  )
}
