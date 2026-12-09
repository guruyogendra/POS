import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarClock, History, Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { FormField } from '@/components/common/FormField'
import { NativeSelect } from '@/components/common/NativeSelect'
import { EmptyState, QueryState } from '@/components/common/QueryState'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { useApi } from '@/data/api-context'
import { errorMessage } from '@/data/errors'
import type { TaxRate } from '@/data/models'
import { todayInIndia } from '@/domain/dates'
import { useAuth } from '@/features/auth/use-auth'
import { useOrganizationId } from '@/hooks/use-organization-id'
import { formatDate, formatDateTime, formatPercent } from '@/lib/format'

import { hasErrors, RATE_NOTE_MAX, validateNewTaxRate, validateRateChange, validateTaxRateEdit, type FieldErrors } from './tax-rate-schema'

const RATES_KEY = ['settings', 'tax-rates'] as const
const HISTORY_KEY = ['settings', 'tax-rate-history'] as const

type DialogState =
  | { kind: 'add' }
  | { kind: 'edit'; rate: TaxRate }
  | { kind: 'change'; rate: TaxRate }
  | null

/** GST rates are entered by the business after confirming with its accountant. The app ships with none. */
export function TaxRatesCard() {
  const api = useApi()
  const { can } = useAuth()
  const canManage = can('settings.manage')
  const rates = useQuery({ queryKey: RATES_KEY, queryFn: () => api.settings.listTaxRates() })
  const [dialog, setDialog] = useState<DialogState>(null)
  const [historyFor, setHistoryFor] = useState<string>('all')
  const today = todayInIndia()

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div>
          <CardTitle>GST rates</CardTitle>
          <CardDescription>
            Rates are configured by the business after confirming with the accountant. Nothing is pre-filled. Each product is linked to one rate;
            billing uses the rate in force on the invoice date and is blocked for products without a rate.
          </CardDescription>
        </div>
        {canManage && (
          <Button size="sm" onClick={() => setDialog({ kind: 'add' })}>
            <Plus /> Add rate
          </Button>
        )}
      </CardHeader>
      <CardContent className="grid gap-6">
        {!canManage && (
          <Alert>
            <AlertDescription>You can view GST rates and their history. Only users who can manage settings can add or change rates.</AlertDescription>
          </Alert>
        )}
        <QueryState isLoading={rates.isLoading} error={rates.error} onRetry={() => void rates.refetch()}>
          {rates.data?.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead className="text-right">Rate today ({formatDate(today)})</TableHead>
                  <TableHead>Scheduled change</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rates.data.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="font-medium">{r.name}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatPercent(r.ratePercent)}</TableCell>
                    <TableCell>
                      {r.nextRatePercent !== null && r.nextEffectiveFrom ? (
                        <span className="tabular-nums">
                          {formatPercent(r.nextRatePercent)} from {formatDate(r.nextEffectiveFrom)}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">None</span>
                      )}
                    </TableCell>
                    <TableCell>{r.isActive ? <Badge variant="secondary">Active</Badge> : <Badge variant="outline">Inactive</Badge>}</TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="ghost" aria-label={`History of ${r.name}`} onClick={() => setHistoryFor(r.id)}>
                          <History /> History
                        </Button>
                        {canManage && (
                          <>
                            <Button size="sm" variant="ghost" aria-label={`Rename or (de)activate ${r.name}`} onClick={() => setDialog({ kind: 'edit', rate: r })}>
                              <Pencil /> Edit
                            </Button>
                            <Button size="sm" variant="outline" aria-label={`Change rate of ${r.name}`} onClick={() => setDialog({ kind: 'change', rate: r })}>
                              <CalendarClock /> Change rate
                            </Button>
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <EmptyState
              title="No GST rates configured"
              description="Add the rates your accountant has confirmed for your goods before billing. Nothing is pre-filled."
            />
          )}
        </QueryState>

        <RateHistory rates={rates.data ?? []} selected={historyFor} onSelect={setHistoryFor} />
      </CardContent>

      <Dialog open={dialog !== null} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent>
          {dialog?.kind === 'add' && <AddRateForm onDone={() => setDialog(null)} />}
          {dialog?.kind === 'edit' && <EditRateForm key={dialog.rate.id} rate={dialog.rate} onDone={() => setDialog(null)} />}
          {dialog?.kind === 'change' && <ChangeRateForm key={dialog.rate.id} rate={dialog.rate} onDone={() => setDialog(null)} />}
        </DialogContent>
      </Dialog>
    </Card>
  )
}

function useInvalidateRates() {
  const queryClient = useQueryClient()
  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: RATES_KEY }),
      queryClient.invalidateQueries({ queryKey: HISTORY_KEY }),
      queryClient.invalidateQueries({ queryKey: ['catalog'] }),
    ])
  }
}

function ErrorText({ message }: { message: string | null }) {
  return message ? (
    <p role="alert" className="text-sm text-destructive">
      {message}
    </p>
  ) : null
}

function AddRateForm({ onDone }: { onDone: () => void }) {
  const api = useApi()
  const orgId = useOrganizationId()
  const invalidate = useInvalidateRates()
  const [name, setName] = useState('')
  const [rate, setRate] = useState('')
  const [errors, setErrors] = useState<FieldErrors<'name' | 'rate'>>({})
  const [serverError, setServerError] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: () => api.settings.saveTaxRate(orgId, { name: name.trim(), ratePercent: Number(rate.trim()), isActive: true }),
    onSuccess: async () => {
      toast.success('GST rate added')
      await invalidate()
      onDone()
    },
    onError: (e) => setServerError(errorMessage(e)),
  })

  const submit = () => {
    const e = validateNewTaxRate({ name, rate })
    setErrors(e)
    setServerError(null)
    if (!hasErrors(e)) save.mutate()
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Add GST rate</DialogTitle>
        <DialogDescription>
          Enter a rate your accountant has confirmed. It takes effect today ({formatDate(todayInIndia())}); later changes are scheduled with “Change
          rate”.
        </DialogDescription>
      </DialogHeader>
      <form
        className="grid gap-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <FormField label="Name" htmlFor="taxName" error={errors.name} hint="Your label, e.g. how your accountant refers to it">
          <Input id="taxName" autoComplete="off" value={name} aria-invalid={!!errors.name} onChange={(e) => setName(e.target.value)} />
        </FormField>
        <FormField label="Rate (%)" htmlFor="taxRate" error={errors.rate} hint="0–100, up to 2 decimals">
          <Input id="taxRate" inputMode="decimal" autoComplete="off" value={rate} aria-invalid={!!errors.rate} onChange={(e) => setRate(e.target.value)} />
        </FormField>
        <ErrorText message={serverError} />
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : 'Add rate'}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}

function EditRateForm({ rate, onDone }: { rate: TaxRate; onDone: () => void }) {
  const api = useApi()
  const orgId = useOrganizationId()
  const invalidate = useInvalidateRates()
  const [name, setName] = useState(rate.name)
  const [isActive, setIsActive] = useState(rate.isActive)
  const [errors, setErrors] = useState<FieldErrors<'name'>>({})
  const [serverError, setServerError] = useState<string | null>(null)

  const save = useMutation({
    // The rate value is ignored for an existing id (changes go through set_tax_rate).
    mutationFn: () => api.settings.saveTaxRate(orgId, { id: rate.id, name: name.trim(), ratePercent: rate.ratePercent, isActive }),
    onSuccess: async () => {
      toast.success('GST rate updated')
      await invalidate()
      onDone()
    },
    onError: (e) => setServerError(errorMessage(e)),
  })

  return (
    <>
      <DialogHeader>
        <DialogTitle>Edit {rate.name}</DialogTitle>
        <DialogDescription>Rename or (de)activate. To change the percentage use “Change rate” so the date and reason are recorded.</DialogDescription>
      </DialogHeader>
      <form
        className="grid gap-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          const v = validateTaxRateEdit({ name })
          setErrors(v)
          setServerError(null)
          if (!hasErrors(v)) save.mutate()
        }}
      >
        <FormField label="Name" htmlFor="taxEditName" error={errors.name}>
          <Input id="taxEditName" autoComplete="off" value={name} aria-invalid={!!errors.name} onChange={(e) => setName(e.target.value)} />
        </FormField>
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={isActive} onCheckedChange={setIsActive} aria-label="Active" /> Active (inactive rates cannot be chosen for products)
        </label>
        <ErrorText message={serverError} />
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : 'Save'}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}

function ChangeRateForm({ rate, onDone }: { rate: TaxRate; onDone: () => void }) {
  const api = useApi()
  const invalidate = useInvalidateRates()
  const today = todayInIndia()
  const [value, setValue] = useState('')
  const [effectiveFrom, setEffectiveFrom] = useState('')
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState<FieldErrors<'rate' | 'effectiveFrom' | 'note'>>({})
  const [serverError, setServerError] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: () => api.settings.setTaxRate(rate.id, Number(value.trim()), effectiveFrom, note.trim()),
    onSuccess: async () => {
      toast.success(effectiveFrom === today ? 'GST rate changed from today' : `GST rate change scheduled from ${formatDate(effectiveFrom)}`)
      await invalidate()
      onDone()
    },
    onError: (e) => setServerError(errorMessage(e)),
  })

  return (
    <>
      <DialogHeader>
        <DialogTitle>Change rate — {rate.name}</DialogTitle>
        <DialogDescription>
          In force today: {formatPercent(rate.ratePercent)}. The new rate applies to invoices dated on or after the effective date. Changes cannot be
          backdated; issued invoices keep the rate they were billed at. Every change is kept in the history.
        </DialogDescription>
      </DialogHeader>
      {rate.nextRatePercent !== null && rate.nextEffectiveFrom && (
        <Alert>
          <AlertDescription>
            Already scheduled: {formatPercent(rate.nextRatePercent)} from {formatDate(rate.nextEffectiveFrom)}. A new entry with the same date replaces it; an
            earlier date applies first.
          </AlertDescription>
        </Alert>
      )}
      <form
        className="grid gap-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          const v = validateRateChange({ rate: value, effectiveFrom, note }, todayInIndia())
          setErrors(v)
          setServerError(null)
          if (!hasErrors(v)) save.mutate()
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="New rate (%)" htmlFor="newRate" error={errors.rate} hint="0–100, up to 2 decimals">
            <Input id="newRate" inputMode="decimal" autoComplete="off" value={value} aria-invalid={!!errors.rate} onChange={(e) => setValue(e.target.value)} />
          </FormField>
          <FormField label="Effective from" htmlFor="effectiveFrom" error={errors.effectiveFrom} hint={`Today (${formatDate(today)}) or later`}>
            <Input
              id="effectiveFrom"
              type="date"
              min={today}
              value={effectiveFrom}
              aria-invalid={!!errors.effectiveFrom}
              onChange={(e) => setEffectiveFrom(e.target.value)}
            />
          </FormField>
        </div>
        <FormField label="Reason (required)" htmlFor="rateNote" error={errors.note} hint="e.g. the notification number or your accountant’s advice">
          <Textarea id="rateNote" rows={3} maxLength={RATE_NOTE_MAX} value={note} aria-invalid={!!errors.note} onChange={(e) => setNote(e.target.value)} />
        </FormField>
        <ErrorText message={serverError} />
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : 'Record change'}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}

function RateHistory({ rates, selected, onSelect }: { rates: TaxRate[]; selected: string; onSelect: (id: string) => void }) {
  const api = useApi()
  const taxRateId = selected === 'all' ? undefined : selected
  const history = useQuery({ queryKey: [...HISTORY_KEY, taxRateId ?? 'all'], queryFn: () => api.settings.listTaxRateHistory(taxRateId) })
  const today = todayInIndia()

  return (
    <section className="grid gap-3" aria-labelledby="tax-history-title">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 id="tax-history-title" className="font-medium">
            Rate history
          </h3>
          <p className="text-xs text-muted-foreground">Append-only audit trail: every rate value with its effective date, reason and who recorded it.</p>
        </div>
        <NativeSelect aria-label="Show history for" className="w-56" value={selected} onChange={(e) => onSelect(e.target.value)}>
          <option value="all">All rates</option>
          {rates.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </NativeSelect>
      </div>
      <QueryState isLoading={history.isLoading} error={history.error} onRetry={() => void history.refetch()}>
        {history.data?.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Effective from</TableHead>
                <TableHead>Rate name</TableHead>
                <TableHead className="text-right">Rate</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead>Recorded by</TableHead>
                <TableHead>Recorded at</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {history.data.map((v) => (
                <TableRow key={v.id}>
                  <TableCell className="whitespace-nowrap tabular-nums">
                    {formatDate(v.effectiveFrom)}
                    {v.effectiveFrom > today && (
                      <Badge variant="outline" className="ml-2">
                        Scheduled
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell>{v.taxRateName}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatPercent(v.ratePercent)}</TableCell>
                  <TableCell className="max-w-72 text-sm whitespace-normal">{v.note ?? '—'}</TableCell>
                  <TableCell>{v.createdByName ?? '—'}</TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums">{formatDateTime(v.createdAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <p className="text-sm text-muted-foreground">No rate history yet.</p>
        )}
      </QueryState>
    </section>
  )
}
