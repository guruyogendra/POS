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
import type { Brand } from '@/data/models'
import { useAuth } from '@/features/auth/use-auth'

import { categoryLabel, INT_RE } from '../catalog-utils'
import { StatusBadge } from '../components'
import { useBrands, useCategories } from '../queries'
import { CategoryChecklist } from './CategoryChecklist'
import { ActiveSwitch, EditButton, MasterCard, MasterDialog } from './MasterParts'
import { useSaveMaster } from './use-save-master'

const schema = z.object({
  name: z.string().trim().min(1, { error: 'Name is required' }).max(80, { error: 'At most 80 characters' }),
  sortOrder: z.string().trim().regex(INT_RE, { error: 'Enter a whole number' }),
  isActive: z.boolean(),
  categoryIds: z.array(z.string()),
})
type Values = z.infer<typeof schema>

export function BrandsTab() {
  const { can } = useAuth()
  const canEdit = can('catalog.manage')
  const brands = useBrands()
  const categories = useCategories()
  const [editing, setEditing] = useState<Brand | 'new' | null>(null)
  const allCategories = categories.data ?? []
  const nameOf = new Map(allCategories.map((c) => [c.id, categoryLabel(c, allCategories)]))
  const rows = brands.data ?? []

  return (
    <MasterCard
      title="Brands"
      description="Brands and the categories they are offered in. Linked brands are listed first on the product form; links are a guide, not a restriction. Brands cannot be deleted — deactivate them instead."
      addLabel="Add brand"
      onAdd={canEdit ? () => setEditing('new') : undefined}
      readOnlyHint="You can view brands; editing needs the catalogue manage permission."
    >
      <QueryState isLoading={brands.isLoading || categories.isLoading} error={brands.error ?? categories.error} onRetry={() => void brands.refetch()}>
        {rows.length === 0 ? (
          <EmptyState title="No brands yet" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Brand</TableHead>
                <TableHead>Categories</TableHead>
                <TableHead className="text-right">Sort</TableHead>
                <TableHead>Status</TableHead>
                {canEdit && <TableHead className="w-0" />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((b) => (
                <TableRow key={b.id}>
                  <TableCell className="font-medium">{b.name}</TableCell>
                  <TableCell className="max-w-96 whitespace-normal text-sm">
                    {b.categoryIds.length ? (
                      b.categoryIds
                        .map((id) => nameOf.get(id) ?? '?')
                        .sort()
                        .join(', ')
                    ) : (
                      <span className="text-muted-foreground">Not linked</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{b.sortOrder}</TableCell>
                  <TableCell>
                    <StatusBadge active={b.isActive} />
                  </TableCell>
                  {canEdit && (
                    <TableCell>
                      <EditButton label={`Edit brand ${b.name}`} onClick={() => setEditing(b)} />
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </QueryState>
      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        {editing !== null && <BrandDialog initial={editing === 'new' ? undefined : editing} onDone={() => setEditing(null)} />}
      </Dialog>
    </MasterCard>
  )
}

function BrandDialog({ initial, onDone }: { initial?: Brand; onDone: () => void }) {
  const api = useApi()
  const categories = useCategories()
  const save = useSaveMaster(
    async (org, input: Omit<Brand, 'id'> & { id?: string }) => {
      await api.brands.save(org, input)
    },
    'Brand saved',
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
      sortOrder: String(initial?.sortOrder ?? 0),
      isActive: initial?.isActive ?? true,
      categoryIds: initial?.categoryIds ?? [],
    },
  })

  return (
    <MasterDialog
      title={initial ? `Edit brand ${initial.name}` : 'Add brand'}
      onSubmit={(e) =>
        void handleSubmit((v) =>
          save.mutate({ id: initial?.id, name: v.name, sortOrder: Number(v.sortOrder), isActive: v.isActive, categoryIds: v.categoryIds }),
        )(e)
      }
      pending={save.isPending}
      error={save.error}
    >
      <FormField label="Brand name" htmlFor="brand-name" error={errors.name?.message}>
        <Input id="brand-name" placeholder="e.g. Brand name" aria-invalid={Boolean(errors.name)} {...register('name')} />
      </FormField>
      <FormField label="Sort order" htmlFor="brand-sort" error={errors.sortOrder?.message} hint="Lower numbers are listed first.">
        <Input id="brand-sort" inputMode="numeric" aria-invalid={Boolean(errors.sortOrder)} {...register('sortOrder')} />
      </FormField>
      <Controller control={control} name="isActive" render={({ field }) => <ActiveSwitch id="brand-active" checked={field.value} onChange={field.onChange} />} />
      <Controller
        control={control}
        name="categoryIds"
        render={({ field }) => (
          <CategoryChecklist
            idPrefix="brand-cat"
            legend="Offered in categories"
            hint="Products in these categories list this brand first."
            categories={categories.data ?? []}
            value={field.value}
            onChange={field.onChange}
          />
        )}
      />
    </MasterDialog>
  )
}
