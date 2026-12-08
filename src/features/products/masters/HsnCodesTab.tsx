import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { z } from 'zod'

import { FormField } from '@/components/common/FormField'
import { EmptyState, QueryState } from '@/components/common/QueryState'
import { Dialog } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useApi } from '@/data/api-context'
import type { HsnCode, TaxRate } from '@/data/models'
import { isValidHsnCode } from '@/domain/gst'
import { useAuth } from '@/features/auth/use-auth'

import { selectableOptions, taxRateLabel } from '../catalog-utils'
import { OptionSelect } from '../components'
import { useHsnCodes, useTaxRates } from '../queries'
import { EditButton, MasterCard, MasterDialog } from './MasterParts'
import { useSaveMaster } from './use-save-master'

const schema = z.object({
  code: z.string().trim().refine(isValidHsnCode, { error: 'HSN code must be 4, 6 or 8 digits' }),
  description: z.string().max(500, { error: 'At most 500 characters' }),
  defaultTaxRateId: z.string(),
})
type Values = z.infer<typeof schema>

export function HsnCodesTab() {
  const { can } = useAuth()
  const canEdit = can('catalog.manage')
  const hsnCodes = useHsnCodes()
  const taxRates = useTaxRates()
  const [editing, setEditing] = useState<HsnCode | 'new' | null>(null)
  const all = hsnCodes.data ?? []
  const rates = taxRates.data ?? []

  return (
    <MasterCard
      title="HSN codes"
      description="Harmonised System codes printed on GST invoices. A default GST rate is suggested when the code is chosen on a product."
      addLabel="Add HSN code"
      onAdd={canEdit ? () => setEditing('new') : undefined}
      readOnlyHint="You can view HSN codes; editing needs the catalogue manage permission."
    >
      <QueryState isLoading={hsnCodes.isLoading} error={hsnCodes.error} onRetry={() => void hsnCodes.refetch()}>
        {all.length === 0 ? (
          <EmptyState title="No HSN codes yet" description="Add the HSN codes your products use, as advised by your tax consultant." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Code</TableHead>
                <TableHead>Description</TableHead>
                <TableHead>Default GST rate</TableHead>
                {canEdit && <TableHead className="w-0" />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {all.map((h) => {
                const rate = rates.find((r) => r.id === h.defaultTaxRateId)
                return (
                  <TableRow key={h.id}>
                    <TableCell className="font-mono">{h.code}</TableCell>
                    <TableCell className="max-w-80 truncate text-muted-foreground">{h.description ?? '—'}</TableCell>
                    <TableCell>{rate ? taxRateLabel(rate) : '—'}</TableCell>
                    {canEdit && (
                      <TableCell>
                        <EditButton label={`Edit HSN code ${h.code}`} onClick={() => setEditing(h)} />
                      </TableCell>
                    )}
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </QueryState>
      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        {editing !== null && <HsnDialog initial={editing === 'new' ? undefined : editing} rates={rates} onDone={() => setEditing(null)} />}
      </Dialog>
    </MasterCard>
  )
}

function HsnDialog({ initial, rates, onDone }: { initial?: HsnCode; rates: TaxRate[]; onDone: () => void }) {
  const api = useApi()
  const save = useSaveMaster(
    (org, input: Omit<HsnCode, 'id'> & { id?: string }) => api.catalog.saveHsnCode(org, input),
    initial ? 'HSN code updated' : 'HSN code added',
    onDone,
  )
  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { code: initial?.code ?? '', description: initial?.description ?? '', defaultTaxRateId: initial?.defaultTaxRateId ?? '' },
  })
  const rateOptions = selectableOptions(rates, initial?.defaultTaxRateId).map((r) => ({ value: r.id, label: taxRateLabel(r) }))

  return (
    <MasterDialog
      title={initial ? 'Edit HSN code' : 'Add HSN code'}
      onSubmit={(e) =>
        void handleSubmit((v) =>
          save.mutate({ id: initial?.id, code: v.code, description: v.description.trim() || null, defaultTaxRateId: v.defaultTaxRateId || null }),
        )(e)
      }
      pending={save.isPending}
      error={save.error}
    >
      <FormField label="HSN code" htmlFor="hsn-code" error={errors.code?.message} hint="4, 6 or 8 digits.">
        <Input id="hsn-code" inputMode="numeric" placeholder="e.g. 0000" aria-invalid={Boolean(errors.code)} {...register('code')} />
      </FormField>
      <FormField label="Description" htmlFor="hsn-description" error={errors.description?.message}>
        <Input id="hsn-description" placeholder="Optional" {...register('description')} />
      </FormField>
      <FormField
        label="Default GST rate"
        htmlFor="hsn-rate"
        hint={rates.length ? 'Optional. Suggested for products that use this code.' : 'No GST rates configured yet — add them in Settings → GST.'}
      >
        <Controller
          control={control}
          name="defaultTaxRateId"
          render={({ field }) => (
            <OptionSelect id="hsn-rate" value={field.value} onChange={field.onChange} options={rateOptions} allowNone placeholder="—" disabled={rates.length === 0} />
          )}
        />
      </FormField>
    </MasterDialog>
  )
}
