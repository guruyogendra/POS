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
import type { BulkDiscountRuleModel, Category } from '@/data/models'
import { useAuth } from '@/features/auth/use-auth'
import { formatPercent, formatQuantity } from '@/lib/format'

import { categoryLabel, PERCENT_RE, QUANTITY_RE, selectableOptions, TIER_LABELS } from '../catalog-utils'
import { OptionSelect, StatusBadge } from '../components'
import { useBulkRules, useCategories } from '../queries'
import { ActiveSwitch, EditButton, MasterCard, MasterDialog } from './MasterParts'
import { useSaveMaster } from './use-save-master'

const schema = z.object({
  name: z.string().trim().min(1, { error: 'Name is required' }).max(80, { error: 'At most 80 characters' }),
  tier: z.enum(['both', 'retail', 'wholesale']),
  categoryId: z.string(),
  minQuantity: z
    .string()
    .trim()
    .refine((v) => QUANTITY_RE.test(v) && Number(v) > 0, { error: 'Enter a quantity greater than 0 (up to 3 decimals)' }),
  discountPercent: z
    .string()
    .trim()
    .refine((v) => PERCENT_RE.test(v) && Number(v) > 0 && Number(v) <= 100, { error: 'Enter a percentage above 0 and at most 100' }),
  isActive: z.boolean(),
})
type Values = z.infer<typeof schema>
type RuleInput = Omit<BulkDiscountRuleModel, 'id'> & { id?: string }

export function BulkRulesTab() {
  const { can } = useAuth()
  const canEdit = can('pricing.manage')
  const rules = useBulkRules()
  const categories = useCategories()
  const [editing, setEditing] = useState<BulkDiscountRuleModel | 'new' | null>(null)
  const all = rules.data ?? []
  const allCategories = categories.data ?? []
  const categoryName = (id: string | null) => {
    if (!id) return 'All categories'
    const c = allCategories.find((x) => x.id === id)
    return c ? categoryLabel(c, allCategories) : '—'
  }

  return (
    <MasterCard
      title="Bulk discount rules"
      description="Automatic percentage discounts when a line's quantity reaches a threshold (meters or pieces)."
      addLabel="Add rule"
      onAdd={canEdit ? () => setEditing('new') : undefined}
      readOnlyHint="You can view rules; changing them needs the pricing permission (owner or manager)."
    >
      <QueryState isLoading={rules.isLoading} error={rules.error} onRetry={() => void rules.refetch()}>
        {all.length === 0 ? (
          <EmptyState title="No bulk discount rules" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Tier</TableHead>
                <TableHead>Applies to</TableHead>
                <TableHead className="text-right">Min quantity</TableHead>
                <TableHead className="text-right">Discount</TableHead>
                <TableHead>Status</TableHead>
                {canEdit && <TableHead className="w-0" />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {all.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-medium">{r.name}</TableCell>
                  <TableCell>{r.tier ? TIER_LABELS[r.tier] : 'Retail & wholesale'}</TableCell>
                  <TableCell>{r.productId ? 'A specific product' : categoryName(r.categoryId)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatQuantity(r.minQuantity, r.minQuantity % 1 === 0 ? 0 : 3)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatPercent(r.discountPercent)}</TableCell>
                  <TableCell>
                    <StatusBadge active={r.isActive} />
                  </TableCell>
                  {canEdit && (
                    <TableCell>
                      <EditButton label={`Edit rule ${r.name}`} onClick={() => setEditing(r)} />
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </QueryState>
      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        {editing !== null && (
          <BulkRuleDialog initial={editing === 'new' ? undefined : editing} categories={allCategories} onDone={() => setEditing(null)} />
        )}
      </Dialog>
    </MasterCard>
  )
}

function BulkRuleDialog({ initial, categories, onDone }: { initial?: BulkDiscountRuleModel; categories: Category[]; onDone: () => void }) {
  const api = useApi()
  const save = useSaveMaster((org, input: RuleInput) => api.catalog.saveBulkRule(org, input), initial ? 'Rule updated' : 'Rule added', onDone)
  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: initial?.name ?? '',
      tier: initial?.tier ?? 'both',
      categoryId: initial?.categoryId ?? '',
      minQuantity: initial ? String(initial.minQuantity) : '',
      discountPercent: initial ? String(initial.discountPercent) : '',
      isActive: initial?.isActive ?? true,
    },
  })
  const categoryOptions = selectableOptions(categories, initial?.categoryId).map((c) => ({ value: c.id, label: categoryLabel(c, categories) }))

  return (
    <MasterDialog
      title={initial ? 'Edit bulk discount rule' : 'Add bulk discount rule'}
      description="Gives a percentage discount on sale lines whose quantity reaches the minimum."
      onSubmit={(e) =>
        void handleSubmit((v) =>
          save.mutate({
            id: initial?.id,
            name: v.name,
            tier: v.tier === 'both' ? null : v.tier,
            categoryId: v.categoryId || null,
            productId: initial?.productId ?? null,
            minQuantity: Number(v.minQuantity),
            discountPercent: Number(v.discountPercent),
            isActive: v.isActive,
          }),
        )(e)
      }
      pending={save.isPending}
      error={save.error}
    >
      <FormField label="Name" htmlFor="rule-name" error={errors.name?.message}>
        <Input id="rule-name" placeholder="e.g. Bulk tier 1" aria-invalid={Boolean(errors.name)} {...register('name')} />
      </FormField>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <FormField label="Price tier" htmlFor="rule-tier">
          <Controller
            control={control}
            name="tier"
            render={({ field }) => (
              <OptionSelect
                id="rule-tier"
                value={field.value}
                onChange={(v) => field.onChange(v === 'retail' || v === 'wholesale' ? v : 'both')}
                options={[
                  { value: 'both', label: 'Retail & wholesale' },
                  { value: 'retail', label: 'Retail only' },
                  { value: 'wholesale', label: 'Wholesale only' },
                ]}
              />
            )}
          />
        </FormField>
        <FormField label="Category" htmlFor="rule-category" hint={initial?.productId ? 'This rule is limited to a specific product.' : undefined}>
          <Controller
            control={control}
            name="categoryId"
            render={({ field }) => (
              <OptionSelect id="rule-category" value={field.value} onChange={field.onChange} options={categoryOptions} allowNone noneLabel="All categories" placeholder="All categories" />
            )}
          />
        </FormField>
      </div>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <FormField label="Minimum quantity" htmlFor="rule-min" error={errors.minQuantity?.message} hint="Meters or pieces per line.">
          <Input id="rule-min" inputMode="decimal" placeholder="e.g. 10" aria-invalid={Boolean(errors.minQuantity)} {...register('minQuantity')} />
        </FormField>
        <FormField label="Discount %" htmlFor="rule-discount" error={errors.discountPercent?.message}>
          <Input id="rule-discount" inputMode="decimal" placeholder="e.g. 5" aria-invalid={Boolean(errors.discountPercent)} {...register('discountPercent')} />
        </FormField>
      </div>
      <Controller control={control} name="isActive" render={({ field }) => <ActiveSwitch id="rule-active" checked={field.value} onChange={field.onChange} />} />
    </MasterDialog>
  )
}
