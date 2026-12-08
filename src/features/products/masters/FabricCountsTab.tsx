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
import type { FabricCount } from '@/data/models'
import { useAuth } from '@/features/auth/use-auth'

import { INT_RE } from '../catalog-utils'
import { StatusBadge } from '../components'
import { useFabricCounts } from '../queries'
import { ActiveSwitch, EditButton, MasterCard, MasterDialog } from './MasterParts'
import { useSaveMaster } from './use-save-master'

const schema = z.object({
  label: z.string().trim().min(1, { error: 'Label is required' }).max(40, { error: 'At most 40 characters' }),
  description: z.string().max(500, { error: 'At most 500 characters' }),
  sortOrder: z.string().trim().regex(INT_RE, { error: 'Enter a whole number' }),
  isActive: z.boolean(),
})
type Values = z.infer<typeof schema>

export function FabricCountsTab() {
  const { can } = useAuth()
  const canEdit = can('catalog.manage')
  const counts = useFabricCounts()
  const [editing, setEditing] = useState<FabricCount | 'new' | null>(null)
  const all = counts.data ?? []

  return (
    <MasterCard
      title="Fabric counts"
      description="Yarn / thread counts used to describe fabric variants."
      addLabel="Add fabric count"
      onAdd={canEdit ? () => setEditing('new') : undefined}
      readOnlyHint="You can view fabric counts; editing needs the catalogue manage permission."
    >
      <QueryState isLoading={counts.isLoading} error={counts.error} onRetry={() => void counts.refetch()}>
        {all.length === 0 ? (
          <EmptyState title="No fabric counts yet" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Label</TableHead>
                <TableHead>Description</TableHead>
                <TableHead className="text-right">Sort</TableHead>
                <TableHead>Status</TableHead>
                {canEdit && <TableHead className="w-0" />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {all.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">{c.label}</TableCell>
                  <TableCell className="max-w-72 truncate text-muted-foreground">{c.description ?? '—'}</TableCell>
                  <TableCell className="text-right tabular-nums">{c.sortOrder}</TableCell>
                  <TableCell>
                    <StatusBadge active={c.isActive} />
                  </TableCell>
                  {canEdit && (
                    <TableCell>
                      <EditButton label={`Edit fabric count ${c.label}`} onClick={() => setEditing(c)} />
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </QueryState>
      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        {editing !== null && <FabricCountDialog initial={editing === 'new' ? undefined : editing} onDone={() => setEditing(null)} />}
      </Dialog>
    </MasterCard>
  )
}

function FabricCountDialog({ initial, onDone }: { initial?: FabricCount; onDone: () => void }) {
  const api = useApi()
  const save = useSaveMaster(
    (org, input: Omit<FabricCount, 'id'> & { id?: string }) => api.catalog.saveFabricCount(org, input),
    initial ? 'Fabric count updated' : 'Fabric count added',
    onDone,
  )
  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      label: initial?.label ?? '',
      description: initial?.description ?? '',
      sortOrder: String(initial?.sortOrder ?? 0),
      isActive: initial?.isActive ?? true,
    },
  })

  return (
    <MasterDialog
      title={initial ? 'Edit fabric count' : 'Add fabric count'}
      onSubmit={(e) =>
        void handleSubmit((v) =>
          save.mutate({ id: initial?.id, label: v.label, description: v.description.trim() || null, sortOrder: Number(v.sortOrder), isActive: v.isActive }),
        )(e)
      }
      pending={save.isPending}
      error={save.error}
    >
      <FormField label="Label" htmlFor="fc-label" error={errors.label?.message}>
        <Input id="fc-label" placeholder="e.g. Count A" aria-invalid={Boolean(errors.label)} {...register('label')} />
      </FormField>
      <FormField label="Description" htmlFor="fc-description" error={errors.description?.message}>
        <Input id="fc-description" placeholder="Optional" {...register('description')} />
      </FormField>
      <FormField label="Sort order" htmlFor="fc-sort" error={errors.sortOrder?.message} hint="Lower numbers are listed first.">
        <Input id="fc-sort" inputMode="numeric" aria-invalid={Boolean(errors.sortOrder)} {...register('sortOrder')} />
      </FormField>
      <Controller control={control} name="isActive" render={({ field }) => <ActiveSwitch id="fc-active" checked={field.value} onChange={field.onChange} />} />
    </MasterDialog>
  )
}
