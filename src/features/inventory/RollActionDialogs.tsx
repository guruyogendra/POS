import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { useForm, useWatch } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'

import { FormField } from '@/components/common/FormField'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useApi } from '@/data/api-context'
import { errorMessage } from '@/data/errors'
import type { Roll } from '@/data/models'
import { DomainError } from '@/domain/errors'
import { fromMilli, toMilli } from '@/domain/quantity'
import { adjustRoll, markRollDamaged, recordRollDamage, type RollChangeResult, type RollState } from '@/domain/rolls'
import { formatStock } from '@/lib/format'

import { meterError, useInvalidateStock, useRemnantThresholdMilli } from './queries'
import { FormError, RollStatusBadge } from './ui'

function rollState(r: Roll): RollState {
  return {
    id: r.id,
    rollCode: r.rollCode,
    originalLengthMilli: toMilli(r.originalLength),
    remainingLengthMilli: toMilli(r.remainingLength),
    status: r.status,
  }
}

function RollSummary({ roll }: { roll: Roll }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/50 p-3 text-sm">
      <div>
        <p className="font-mono font-semibold">{roll.rollCode}</p>
        <p className="text-muted-foreground">
          {roll.productName} · {roll.sku}
        </p>
      </div>
      <div className="text-right">
        <p className="tabular-nums">
          {formatStock(roll.remainingLength, 'meter')} <span className="text-muted-foreground">of {formatStock(roll.originalLength, 'meter')}</span>
        </p>
        <RollStatusBadge status={roll.status} />
      </div>
    </div>
  )
}

/** Client-side preview using the domain rules; the server re-validates. */
function Preview({ compute }: { compute: () => RollChangeResult | null }) {
  let result: RollChangeResult | null = null
  let problem: string | null = null
  try {
    result = compute()
  } catch (e) {
    problem = e instanceof DomainError ? e.message : null
  }
  if (problem) return <p className="text-sm text-destructive">{problem}</p>
  if (!result) return null
  return (
    <p className="flex flex-wrap items-center gap-2 text-sm" data-testid="roll-preview">
      Remaining after: <strong className="tabular-nums">{formatStock(fromMilli(result.roll.remainingLengthMilli), 'meter')}</strong>
      <RollStatusBadge status={result.roll.status} />
    </p>
  )
}

const damageSchema = z.object({
  mode: z.enum(['partial', 'whole']),
  length: z.string(),
  reason: z.string().trim().min(3, { error: 'Describe the damage (at least 3 characters)' }).max(500),
})
type DamageValues = z.infer<typeof damageSchema>

export function RecordDamageDialog({ roll, onClose }: { roll: Roll | null; onClose: () => void }) {
  return (
    <Dialog open={roll !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">{roll && <DamageForm key={roll.id} roll={roll} onClose={onClose} />}</DialogContent>
    </Dialog>
  )
}

function DamageForm({ roll, onClose }: { roll: Roll; onClose: () => void }) {
  const api = useApi()
  const invalidate = useInvalidateStock()
  const threshold = useRemnantThresholdMilli()
  const form = useForm<DamageValues>({
    resolver: zodResolver(
      damageSchema.superRefine((v, ctx) => {
        if (v.mode !== 'partial') return
        const err = meterError(v.length)
        if (err) ctx.addIssue({ code: 'custom', path: ['length'], message: err })
        else if (toMilli(v.length.trim()) > toMilli(roll.remainingLength))
          ctx.addIssue({ code: 'custom', path: ['length'], message: `Cannot exceed the remaining ${formatStock(roll.remainingLength, 'meter')}` })
      }),
    ),
    defaultValues: { mode: 'partial', length: '', reason: '' },
  })
  const mutation = useMutation({
    mutationFn: (v: DamageValues) => api.inventory.recordRollDamage(roll.id, v.mode === 'whole' ? null : Number(v.length.trim()), v.reason.trim()),
    onSuccess: async (_d, v) => {
      toast.success(v.mode === 'whole' ? `Roll ${roll.rollCode} written off` : `Damage recorded on ${roll.rollCode}`)
      await invalidate()
      onClose()
    },
  })
  const mode = useWatch({ control: form.control, name: 'mode' })
  const length = useWatch({ control: form.control, name: 'length' })
  const errors = form.formState.errors

  return (
    <form onSubmit={form.handleSubmit((v) => mutation.mutate(v))} noValidate className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Record damage</DialogTitle>
        <DialogDescription>Damaged length is written off and recorded in the stock journal.</DialogDescription>
      </DialogHeader>
      <RollSummary roll={roll} />
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">What is damaged?</legend>
        <label className="flex items-center gap-2 text-sm">
          <input type="radio" value="partial" {...form.register('mode')} /> Part of the roll
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="radio" value="whole" {...form.register('mode')} /> Whole roll (write off {formatStock(roll.remainingLength, 'meter')})
        </label>
      </fieldset>
      {mode === 'partial' && (
        <FormField label="Damaged length (m)" htmlFor="damage-length" error={errors.length?.message}>
          <Input id="damage-length" inputMode="decimal" autoComplete="off" aria-invalid={!!errors.length} {...form.register('length')} />
        </FormField>
      )}
      <Preview
        compute={() => {
          const rules = { remnantThresholdMilli: threshold }
          if (mode === 'whole') return markRollDamaged(rollState(roll))
          if (meterError(length)) return null
          return recordRollDamage(rollState(roll), toMilli(length.trim()), rules)
        }}
      />
      <FormField label="Reason" htmlFor="damage-reason" error={errors.reason?.message}>
        <Textarea id="damage-reason" rows={2} aria-invalid={!!errors.reason} {...form.register('reason')} />
      </FormField>
      <FormError message={mutation.error ? errorMessage(mutation.error) : null} />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant={mode === 'whole' ? 'destructive' : 'default'} disabled={mutation.isPending}>
          {mode === 'whole' ? 'Write off roll' : 'Record damage'}
        </Button>
      </DialogFooter>
    </form>
  )
}

const adjustSchema = z.object({
  remaining: z.string(),
  reason: z.string().trim().min(3, { error: 'Give a reason (at least 3 characters)' }).max(500),
})
type AdjustValues = z.infer<typeof adjustSchema>

export function AdjustRollDialog({ roll, onClose }: { roll: Roll | null; onClose: () => void }) {
  return (
    <Dialog open={roll !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">{roll && <AdjustForm key={roll.id} roll={roll} onClose={onClose} />}</DialogContent>
    </Dialog>
  )
}

function AdjustForm({ roll, onClose }: { roll: Roll; onClose: () => void }) {
  const api = useApi()
  const invalidate = useInvalidateStock()
  const threshold = useRemnantThresholdMilli()
  const form = useForm<AdjustValues>({
    resolver: zodResolver(
      adjustSchema.superRefine((v, ctx) => {
        const err = meterError(v.remaining, { allowZero: true })
        if (err) return ctx.addIssue({ code: 'custom', path: ['remaining'], message: err })
        const milli = toMilli(v.remaining.trim())
        if (milli > toMilli(roll.originalLength))
          ctx.addIssue({ code: 'custom', path: ['remaining'], message: `Cannot exceed the original ${formatStock(roll.originalLength, 'meter')}` })
        else if (milli === toMilli(roll.remainingLength))
          ctx.addIssue({ code: 'custom', path: ['remaining'], message: 'This is the current remaining length' })
      }),
    ),
    defaultValues: { remaining: String(roll.remainingLength), reason: '' },
  })
  const mutation = useMutation({
    mutationFn: (v: AdjustValues) => api.inventory.adjustRollLength(roll.id, Number(v.remaining.trim()), v.reason.trim()),
    onSuccess: async () => {
      toast.success(`Remaining length of ${roll.rollCode} updated`)
      await invalidate()
      onClose()
    },
  })
  const remaining = useWatch({ control: form.control, name: 'remaining' })
  const errors = form.formState.errors

  return (
    <form onSubmit={form.handleSubmit((v) => mutation.mutate(v))} noValidate className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Adjust remaining length</DialogTitle>
        <DialogDescription>Correct the system after physically measuring the roll.</DialogDescription>
      </DialogHeader>
      <RollSummary roll={roll} />
      <FormField
        label="Measured remaining length (m)"
        htmlFor="adjust-remaining"
        hint={`Between 0 and ${formatStock(roll.originalLength, 'meter')}`}
        error={errors.remaining?.message}
      >
        <Input id="adjust-remaining" inputMode="decimal" autoComplete="off" aria-invalid={!!errors.remaining} {...form.register('remaining')} />
      </FormField>
      <Preview
        compute={() => {
          if (meterError(remaining, { allowZero: true })) return null
          if (toMilli(remaining.trim()) === toMilli(roll.remainingLength)) return null
          return adjustRoll(rollState(roll), toMilli(remaining.trim()), { remnantThresholdMilli: threshold })
        }}
      />
      <FormField label="Reason" htmlFor="adjust-reason" error={errors.reason?.message}>
        <Textarea id="adjust-reason" rows={2} aria-invalid={!!errors.reason} {...form.register('reason')} />
      </FormField>
      <FormError message={mutation.error ? errorMessage(mutation.error) : null} />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={mutation.isPending}>
          Save adjustment
        </Button>
      </DialogFooter>
    </form>
  )
}
