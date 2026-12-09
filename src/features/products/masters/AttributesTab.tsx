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

import { ATTRIBUTE_KINDS, ATTRIBUTE_LABELS, categoryLabel, INT_RE } from '../catalog-utils'
import { StatusBadge } from '../components'
import { useAttributes, useAttributeScopes, useCategories } from '../queries'
import { CategoryChecklist } from './CategoryChecklist'
import { ActiveSwitch, EditButton, MasterCard, MasterDialog } from './MasterParts'
import { useSaveMaster } from './use-save-master'

const schema = z.object({
  value: z.string().trim().min(1, { error: 'Value is required' }).max(60, { error: 'At most 60 characters' }),
  sortOrder: z.string().trim().regex(INT_RE, { error: 'Enter a whole number' }),
  isActive: z.boolean(),
  categoryIds: z.array(z.string()),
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
  const scopes = useAttributeScopes()
  const categories = useCategories()
  const allCategories = categories.data ?? []
  const categoryName = new Map(allCategories.map((c) => [c.id, categoryLabel(c, allCategories)]))
  const scopeOf = (id: string) => (scopes.data ?? []).filter((s) => s.attributeValueId === id).map((s) => s.categoryId)
  const [kind, setKind] = useState<AttributeKind>('colour')
  const [editing, setEditing] = useState<AttributeValue | 'new' | null>(null)
  const values = (attributes.data ?? []).filter((a) => a.attribute === kind)
  const label = ATTRIBUTE_LABELS[kind]

  return (
    <MasterCard
      title="Attributes"
      description="Sizes, colours, designs, fabrics and other values that describe variants. A value can be limited to some categories (e.g. S–XXXL for garments, Single/Double/King size for bedsheets); values without categories are offered everywhere."
      addLabel={`Add ${label.toLowerCase()}`}
      onAdd={canEdit ? () => setEditing('new') : undefined}
      readOnlyHint="You can view attributes; editing needs the catalogue manage permission."
    >
      <Tabs value={kind} onValueChange={(v) => isKind(v) && setKind(v)} className="gap-4">
        <div className="max-w-full overflow-x-auto overflow-y-hidden">
          <TabsList aria-label="Attribute type">
            {ATTRIBUTE_KINDS.map((k) => (
              <TabsTrigger key={k} value={k}>
                {ATTRIBUTE_LABELS[k]}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        <TabsContent value={kind}>
          <QueryState
            isLoading={attributes.isLoading || scopes.isLoading}
            error={attributes.error ?? scopes.error}
            onRetry={() => void Promise.all([attributes.refetch(), scopes.refetch()])}
          >
            {values.length === 0 ? (
              <EmptyState title={`No ${label.toLowerCase()} values yet`} />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{label}</TableHead>
                    <TableHead>Categories</TableHead>
                    <TableHead className="text-right">Sort</TableHead>
                    <TableHead>Status</TableHead>
                    {canEdit && <TableHead className="w-0" />}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {values.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell className="font-medium">{a.value}</TableCell>
                      <TableCell className="max-w-96 whitespace-normal text-sm">
                        {scopeOf(a.id).length ? (
                          scopeOf(a.id)
                            .map((id) => categoryName.get(id) ?? '?')
                            .sort()
                            .join(', ')
                        ) : (
                          <span className="text-muted-foreground">All categories</span>
                        )}
                      </TableCell>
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
        {editing !== null && (
          <AttributeDialog
            kind={kind}
            initial={editing === 'new' ? undefined : editing}
            initialCategoryIds={editing === 'new' ? [] : scopeOf(editing.id)}
            onDone={() => setEditing(null)}
          />
        )}
      </Dialog>
    </MasterCard>
  )
}

type AttributeSaveInput = Omit<AttributeValue, 'id'> & { id?: string; categoryIds: string[]; previousCategoryIds: string[] }

function AttributeDialog({
  kind,
  initial,
  initialCategoryIds,
  onDone,
}: {
  kind: AttributeKind
  initial?: AttributeValue
  initialCategoryIds: string[]
  onDone: () => void
}) {
  const api = useApi()
  const categories = useCategories()
  const attribute = initial?.attribute ?? kind
  const label = ATTRIBUTE_LABELS[attribute]
  const save = useSaveMaster(
    async (org, { categoryIds, previousCategoryIds, ...input }: AttributeSaveInput) => {
      await api.catalog.saveAttribute(org, input)
      const sameScope = categoryIds.length === previousCategoryIds.length && categoryIds.every((c) => previousCategoryIds.includes(c))
      if (sameScope) return
      // saveAttribute does not return the id of a new value; look it up by its (unique) text.
      const id =
        input.id ??
        (await api.catalog.listAttributes(input.attribute)).find((a) => a.value.trim().toLowerCase() === input.value.trim().toLowerCase())?.id
      if (!id) throw new Error('Saved, but the value could not be found to set its categories. Edit it again to set them.')
      await api.attributeScopes.set(org, id, categoryIds)
    },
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
    defaultValues: {
      value: initial?.value ?? '',
      sortOrder: String(initial?.sortOrder ?? 0),
      isActive: initial?.isActive ?? true,
      categoryIds: initialCategoryIds,
    },
  })

  return (
    <MasterDialog
      title={initial ? `Edit ${label.toLowerCase()}` : `Add ${label.toLowerCase()}`}
      onSubmit={(e) =>
        void handleSubmit((v) =>
          save.mutate({
            id: initial?.id,
            attribute,
            value: v.value,
            sortOrder: Number(v.sortOrder),
            isActive: v.isActive,
            categoryIds: v.categoryIds,
            previousCategoryIds: initialCategoryIds,
          }),
        )(e)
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
      <Controller
        control={control}
        name="categoryIds"
        render={({ field }) => (
          <CategoryChecklist
            idPrefix="attr-cat"
            legend="Applies to categories"
            hint="Leave all unticked to offer this value in every category."
            categories={categories.data ?? []}
            value={field.value}
            onChange={field.onChange}
          />
        )}
      />
    </MasterDialog>
  )
}
