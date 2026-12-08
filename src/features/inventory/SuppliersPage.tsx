import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, Search } from 'lucide-react'
import { useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'

import { FormField } from '@/components/common/FormField'
import { PageHeader } from '@/components/common/PageHeader'
import { EmptyState, QueryState } from '@/components/common/QueryState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { useApi } from '@/data/api-context'
import { errorMessage } from '@/data/errors'
import type { Supplier } from '@/data/models'
import { isValidGstin, stateCodeFromGstin } from '@/domain/gst'
import { useAuth } from '@/features/auth/use-auth'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { useOrganizationId } from '@/hooks/use-organization-id'

import { supplierKeys } from './queries'
import { FormError } from './ui'

const optional = (max: number) => z.string().trim().max(max, { error: `At most ${max} characters` })

const schema = z
  .object({
    name: z.string().trim().min(1, { error: 'Required' }).max(200, { error: 'At most 200 characters' }),
    businessName: optional(200),
    gstin: z
      .string()
      .trim()
      .toUpperCase()
      .refine((v) => v === '' || isValidGstin(v), { error: 'Invalid GSTIN (15 characters with a valid check digit)' }),
    phone: z
      .string()
      .trim()
      .refine((v) => v === '' || /^[0-9+() -]{6,20}$/.test(v), { error: '6–20 digits, spaces, +, - or brackets' }),
    email: z
      .string()
      .trim()
      .refine((v) => v === '' || z.email().safeParse(v).success, { error: 'Invalid email address' }),
    addressLine1: optional(300),
    city: optional(100),
    stateName: optional(100),
    stateCode: z
      .string()
      .trim()
      .refine((v) => v === '' || /^\d{2}$/.test(v), { error: 'Two digits, e.g. 29' }),
    paymentTermsDays: z
      .string()
      .trim()
      .refine((v) => v === '' || (/^\d+$/.test(v) && Number(v) <= 3650), { error: 'Whole days between 0 and 3650' }),
    notes: optional(1000),
    isActive: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (v.gstin && v.stateCode && isValidGstin(v.gstin) && stateCodeFromGstin(v.gstin) !== v.stateCode) {
      ctx.addIssue({ code: 'custom', path: ['stateCode'], message: `GSTIN is registered in state ${stateCodeFromGstin(v.gstin)}` })
    }
  })
type Values = z.input<typeof schema>
type Output = z.output<typeof schema>

export function SuppliersPage() {
  const api = useApi()
  const { can } = useAuth()
  const canManage = can('suppliers.manage')
  const [search, setSearch] = useState('')
  const term = useDebouncedValue(search.trim(), 300)
  const suppliers = useQuery({ queryKey: supplierKeys.list(term), queryFn: () => api.suppliers.list(term) })
  const [editing, setEditing] = useState<Supplier | 'new' | null>(null)

  return (
    <>
      <PageHeader
        title="Suppliers"
        description="Mills, wholesalers and other vendors you buy from."
        actions={
          canManage && (
            <Button onClick={() => setEditing('new')}>
              <Plus aria-hidden /> Add supplier
            </Button>
          )
        }
      />
      <div className="relative mb-4 max-w-md">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input className="pl-8" placeholder="Search name or phone" aria-label="Search suppliers" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <QueryState isLoading={suppliers.isLoading} error={suppliers.error} onRetry={() => void suppliers.refetch()}>
        {suppliers.data?.length === 0 ? (
          <EmptyState title={term ? 'No matching suppliers' : 'No suppliers yet'} />
        ) : (
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead className="hidden md:table-cell">GSTIN</TableHead>
                  <TableHead>Phone</TableHead>
                  <TableHead className="hidden lg:table-cell">City / state</TableHead>
                  <TableHead className="hidden sm:table-cell text-right">Terms</TableHead>
                  <TableHead>Status</TableHead>
                  {canManage && (
                    <TableHead className="text-right">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {suppliers.data?.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell>
                      <div className="font-medium">{s.name}</div>
                      {s.businessName && <div className="text-xs text-muted-foreground">{s.businessName}</div>}
                    </TableCell>
                    <TableCell className="hidden font-mono text-xs md:table-cell">{s.gstin ?? '—'}</TableCell>
                    <TableCell className="whitespace-nowrap">{s.phone ?? '—'}</TableCell>
                    <TableCell className="hidden lg:table-cell">
                      {[s.city, s.stateName].filter(Boolean).join(', ') || '—'}
                      {s.stateCode && <span className="text-muted-foreground"> ({s.stateCode})</span>}
                    </TableCell>
                    <TableCell className="hidden text-right tabular-nums sm:table-cell">
                      {s.paymentTermsDays === null ? '—' : `${s.paymentTermsDays} days`}
                    </TableCell>
                    <TableCell>{s.isActive ? <Badge variant="secondary">Active</Badge> : <Badge variant="outline">Inactive</Badge>}</TableCell>
                    {canManage && (
                      <TableCell className="text-right">
                        <Button size="sm" variant="ghost" onClick={() => setEditing(s)} aria-label={`Edit supplier ${s.name}`}>
                          <Pencil aria-hidden /> Edit
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </QueryState>
      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
          {editing && <SupplierForm key={editing === 'new' ? 'new' : editing.id} supplier={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
        </DialogContent>
      </Dialog>
    </>
  )
}

function SupplierForm({ supplier, onClose }: { supplier: Supplier | null; onClose: () => void }) {
  const api = useApi()
  const qc = useQueryClient()
  const organizationId = useOrganizationId()
  const form = useForm<Values, unknown, Output>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: supplier?.name ?? '',
      businessName: supplier?.businessName ?? '',
      gstin: supplier?.gstin ?? '',
      phone: supplier?.phone ?? '',
      email: supplier?.email ?? '',
      addressLine1: supplier?.addressLine1 ?? '',
      city: supplier?.city ?? '',
      stateName: supplier?.stateName ?? '',
      stateCode: supplier?.stateCode ?? '',
      paymentTermsDays: supplier?.paymentTermsDays === null || supplier?.paymentTermsDays === undefined ? '' : String(supplier.paymentTermsDays),
      notes: supplier?.notes ?? '',
      isActive: supplier?.isActive ?? true,
    },
  })
  const errors = form.formState.errors
  const mutation = useMutation({
    mutationFn: (v: Output) =>
      api.suppliers.save(organizationId, {
        id: supplier?.id,
        name: v.name,
        businessName: v.businessName || null,
        gstin: v.gstin || null,
        phone: v.phone || null,
        email: v.email || null,
        addressLine1: v.addressLine1 || null,
        city: v.city || null,
        stateName: v.stateName || null,
        stateCode: v.stateCode || (v.gstin ? stateCodeFromGstin(v.gstin) : null),
        paymentTermsDays: v.paymentTermsDays === '' ? null : Number(v.paymentTermsDays),
        notes: v.notes || null,
        isActive: v.isActive,
      }),
    onSuccess: async () => {
      toast.success(supplier ? 'Supplier updated' : 'Supplier added')
      await qc.invalidateQueries({ queryKey: supplierKeys.all })
      onClose()
    },
  })
  const field = (name: keyof Omit<Values, 'isActive' | 'notes'>, label: string, props: { hint?: string; className?: string; inputClass?: string; inputMode?: 'numeric' | 'email' | 'tel' } = {}) => (
    <FormField label={label} htmlFor={`sup-${name}`} hint={props.hint} error={errors[name]?.message} className={props.className}>
      <Input id={`sup-${name}`} autoComplete="off" inputMode={props.inputMode} className={props.inputClass} aria-invalid={!!errors[name]} {...form.register(name)} />
    </FormField>
  )
  return (
    <form onSubmit={form.handleSubmit((v) => mutation.mutate(v))} noValidate className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{supplier ? `Edit ${supplier.name}` : 'Add supplier'}</DialogTitle>
        <DialogDescription>Only the name is required.</DialogDescription>
      </DialogHeader>
      <div className="grid gap-4 sm:grid-cols-2">
        {field('name', 'Name')}
        {field('businessName', 'Business name')}
        {field('gstin', 'GSTIN', { inputClass: 'font-mono uppercase', hint: 'Optional, 15 characters' })}
        {field('phone', 'Phone', { inputMode: 'tel' })}
        {field('email', 'Email', { inputMode: 'email' })}
        {field('paymentTermsDays', 'Payment terms (days)', { inputMode: 'numeric' })}
        {field('addressLine1', 'Address', { className: 'sm:col-span-2' })}
        {field('city', 'City')}
        <div className="grid grid-cols-[1fr_6rem] gap-3">
          {field('stateName', 'State')}
          {field('stateCode', 'Code', { inputMode: 'numeric', hint: 'e.g. 29' })}
        </div>
      </div>
      <FormField label="Notes" htmlFor="sup-notes" error={errors.notes?.message}>
        <Textarea id="sup-notes" rows={2} {...form.register('notes')} />
      </FormField>
      <div className="flex items-center gap-2">
        <Controller control={form.control} name="isActive" render={({ field: f }) => <Switch id="sup-active" checked={f.value} onCheckedChange={f.onChange} />} />
        <Label htmlFor="sup-active">Active</Label>
      </div>
      <FormError message={mutation.error ? errorMessage(mutation.error) : null} />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={mutation.isPending}>
          Save
        </Button>
      </DialogFooter>
    </form>
  )
}
