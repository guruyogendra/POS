import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { z } from 'zod'

import { FormField } from '@/components/common/FormField'
import { EmptyState, QueryState } from '@/components/common/QueryState'
import { Dialog } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { useApi } from '@/data/api-context'
import type { Category } from '@/data/models'
import { useAuth } from '@/features/auth/use-auth'

import { categoryLabel, INT_RE } from '../catalog-utils'
import { OptionSelect, StatusBadge } from '../components'
import { useCategories } from '../queries'
import { ActiveSwitch, EditButton, MasterCard, MasterDialog } from './MasterParts'
import { useSaveMaster } from './use-save-master'

const schema = z.object({
  name: z.string().trim().min(1, { error: 'Name is required' }).max(80, { error: 'At most 80 characters' }),
  parentId: z.string(),
  description: z.string().max(500, { error: 'At most 500 characters' }),
  sortOrder: z.string().trim().regex(INT_RE, { error: 'Enter a whole number' }),
  isActive: z.boolean(),
})
type Values = z.infer<typeof schema>

/** Ids of `id` and all its descendants (cannot be chosen as its parent). */
function selfAndDescendants(id: string, all: Category[]): Set<string> {
  const out = new Set([id])
  let grew = true
  while (grew) {
    grew = false
    for (const c of all) {
      if (c.parentId && out.has(c.parentId) && !out.has(c.id)) {
        out.add(c.id)
        grew = true
      }
    }
  }
  return out
}

export function CategoriesTab() {
  const { can } = useAuth()
  const canEdit = can('catalog.manage')
  const categories = useCategories()
  const [editing, setEditing] = useState<Category | 'new' | null>(null)
  const all = categories.data ?? []

  return (
    <MasterCard
      title="Categories"
      description="Add or rename product categories (e.g. Dhotis, Bath towels, Cotton fabrics). Deactivate instead of deleting. Sizes and other attribute values are limited per category under Attributes."
      addLabel="Add category"
      onAdd={canEdit ? () => setEditing('new') : undefined}
      readOnlyHint="You can view categories; editing needs the catalogue manage permission."
    >
      <QueryState isLoading={categories.isLoading} error={categories.error} onRetry={() => void categories.refetch()}>
        {all.length === 0 ? (
          <EmptyState title="No categories yet" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Description</TableHead>
                <TableHead className="text-right">Sort</TableHead>
                <TableHead>Status</TableHead>
                {canEdit && <TableHead className="w-0" />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {all.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">{categoryLabel(c, all)}</TableCell>
                  <TableCell className="max-w-72 truncate text-muted-foreground">{c.description ?? '—'}</TableCell>
                  <TableCell className="text-right tabular-nums">{c.sortOrder}</TableCell>
                  <TableCell>
                    <StatusBadge active={c.isActive} />
                  </TableCell>
                  {canEdit && (
                    <TableCell>
                      <EditButton label={`Edit category ${c.name}`} onClick={() => setEditing(c)} />
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </QueryState>
      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        {editing !== null && <CategoryDialog initial={editing === 'new' ? undefined : editing} all={all} onDone={() => setEditing(null)} />}
      </Dialog>
    </MasterCard>
  )
}

function CategoryDialog({ initial, all, onDone }: { initial?: Category; all: Category[]; onDone: () => void }) {
  const api = useApi()
  const save = useSaveMaster(
    (org, input: Omit<Category, 'id'> & { id?: string }) => api.catalog.saveCategory(org, input),
    initial ? 'Category updated' : 'Category added',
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
      name: initial?.name ?? '',
      parentId: initial?.parentId ?? '',
      description: initial?.description ?? '',
      sortOrder: String(initial?.sortOrder ?? 0),
      isActive: initial?.isActive ?? true,
    },
  })
  const excluded = initial ? selfAndDescendants(initial.id, all) : new Set<string>()
  const parentOptions = all
    .filter((c) => !excluded.has(c.id) && (c.isActive || c.id === initial?.parentId))
    .map((c) => ({ value: c.id, label: categoryLabel(c, all) }))

  return (
    <MasterDialog
      title={initial ? 'Edit category' : 'Add category'}
      onSubmit={(e) =>
        void handleSubmit((v) =>
          save.mutate({
            id: initial?.id,
            name: v.name,
            parentId: v.parentId || null,
            description: v.description.trim() || null,
            sortOrder: Number(v.sortOrder),
            isActive: v.isActive,
          }),
        )(e)
      }
      pending={save.isPending}
      error={save.error}
    >
      <FormField label="Name" htmlFor="cat-name" error={errors.name?.message}>
        <Input id="cat-name" placeholder="e.g. Shirting" aria-invalid={Boolean(errors.name)} {...register('name')} />
      </FormField>
      <FormField label="Parent category" htmlFor="cat-parent" hint="Optional — for sub-categories.">
        <Controller
          control={control}
          name="parentId"
          render={({ field }) => <OptionSelect id="cat-parent" value={field.value} onChange={field.onChange} options={parentOptions} allowNone noneLabel="— None (top level)" placeholder="—" />}
        />
      </FormField>
      <FormField label="Description" htmlFor="cat-description" error={errors.description?.message}>
        <Textarea id="cat-description" rows={2} {...register('description')} />
      </FormField>
      <FormField label="Sort order" htmlFor="cat-sort" error={errors.sortOrder?.message} hint="Lower numbers are listed first.">
        <Input id="cat-sort" inputMode="numeric" aria-invalid={Boolean(errors.sortOrder)} {...register('sortOrder')} />
      </FormField>
      <Controller control={control} name="isActive" render={({ field }) => <ActiveSwitch id="cat-active" checked={field.value} onChange={field.onChange} />} />
    </MasterDialog>
  )
}
