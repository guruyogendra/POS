import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { z } from 'zod'

import { FormField } from '@/components/common/FormField'
import { EmptyState, QueryState } from '@/components/common/QueryState'
import { Dialog } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useApi } from '@/data/api-context'
import type { AttributeKind, AttributeValue } from '@/data/models'
import { useAuth } from '@/features/auth/use-auth'

import { ATTRIBUTE_KINDS, ATTRIBUTE_LABELS, INT_RE } from '../catalog-utils'
import { StatusBadge } from '../components'
import { useAttributes } from '../queries'
import { ActiveSwitch, EditButton, MasterCard, MasterDialog } from './MasterParts'
import { useSaveMaster } from './use-save-master'

const schema = z.object({
  value: z.string().trim().min(1, { error: 'Value is required' }).max(60, { error: 'At most 60 characters' }),
  sortOrder: z.string().trim().regex(INT_RE, { error: 'Enter a whole number' }),
  isActive: z.boolean(),
})
type Values = z.infer<typeof schema>

const PLACEHOLDERS: Record<AttributeKind, string> = {
  colour: 'e.g. Colour 1',
  width: 'e.g. Width 1',
  design: 'e.g. Design 1',
  quality: 'e.g. Grade 1',
  size: 'e.g. XL or King size',
  fabric: 'e.g. Cotton',
  dimension: 'e.g. 90 x 100 in',
  length: 'e.g. 4 m',
  gsm: 'e.g. 400 GSM',
}

const isKind = (v: string): v is AttributeKind => (ATTRIBUTE_KINDS as readonly string[]).includes(v)

export function AttributesTab() {
  const { can } = useAuth()
  const canEdit = can('catalog.manage')
  const attributes = useAttributes()
  const [kind, setKind] = useState<AttributeKind>('colour')
  const [editing, setEditing] = useState<AttributeValue | 'new' | null>(null)
  const values = (attributes.data ?? []).filter((a) => a.attribute === kind)
  const label = ATTRIBUTE_LABELS[kind]

  return (
    <MasterCard
      title="Attributes"
      description="Colours, widths, designs and qualities that describe variants."
      addLabel={`Add ${label.toLowerCase()}`}
      onAdd={canEdit ? () => setEditing('new') : undefined}
      readOnlyHint="You can view attributes; editing needs the catalogue manage permission."
    >
      <Tabs value={kind} onValueChange={(v) => isKind(v) && setKind(v)} className="gap-4">
        <TabsList aria-label="Attribute type">
          {ATTRIBUTE_KINDS.map((k) => (
            <TabsTrigger key={k} value={k}>
              {ATTRIBUTE_LABELS[k]}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value={kind}>
          <QueryState isLoading={attributes.isLoading} error={attributes.error} onRetry={() => void attributes.refetch()}>
            {values.length === 0 ? (
              <EmptyState title={`No ${label.toLowerCase()} values yet`} />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{label}</TableHead>
                    <TableHead className="text-right">Sort</TableHead>
                    <TableHead>Status</TableHead>
                    {canEdit && <TableHead className="w-0" />}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {values.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell className="font-medium">{a.value}</TableCell>
                      <TableCell className="text-right tabular-nums">{a.sortOrder}</TableCell>
                      <TableCell>
                        <StatusBadge active={a.isActive} />
                      </TableCell>
                      {canEdit && (
                        <TableCell>
                          <EditButton label={`Edit ${label.toLowerCase()} ${a.value}`} onClick={() => setEditing(a)} />
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </QueryState>
        </TabsContent>
      </Tabs>
      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        {editing !== null && <AttributeDialog kind={kind} initial={editing === 'new' ? undefined : editing} onDone={() => setEditing(null)} />}
      </Dialog>
    </MasterCard>
  )
}

function AttributeDialog({ kind, initial, onDone }: { kind: AttributeKind; initial?: AttributeValue; onDone: () => void }) {
  const api = useApi()
  const attribute = initial?.attribute ?? kind
  const label = ATTRIBUTE_LABELS[attribute]
  const save = useSaveMaster(
    (org, input: Omit<AttributeValue, 'id'> & { id?: string }) => api.catalog.saveAttribute(org, input),
    `${label} saved`,
    onDone,
  )
  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { value: initial?.value ?? '', sortOrder: String(initial?.sortOrder ?? 0), isActive: initial?.isActive ?? true },
  })

  return (
    <MasterDialog
      title={initial ? `Edit ${label.toLowerCase()}` : `Add ${label.toLowerCase()}`}
      onSubmit={(e) =>
        void handleSubmit((v) => save.mutate({ id: initial?.id, attribute, value: v.value, sortOrder: Number(v.sortOrder), isActive: v.isActive }))(e)
      }
      pending={save.isPending}
      error={save.error}
    >
      <FormField label={label} htmlFor="attr-value" error={errors.value?.message}>
        <Input id="attr-value" placeholder={PLACEHOLDERS[attribute]} aria-invalid={Boolean(errors.value)} {...register('value')} />
      </FormField>
      <FormField label="Sort order" htmlFor="attr-sort" error={errors.sortOrder?.message} hint="Lower numbers are listed first.">
        <Input id="attr-sort" inputMode="numeric" aria-invalid={Boolean(errors.sortOrder)} {...register('sortOrder')} />
      </FormField>
      <Controller control={control} name="isActive" render={({ field }) => <ActiveSwitch id="attr-active" checked={field.value} onChange={field.onChange} />} />
    </MasterDialog>
  )
}
