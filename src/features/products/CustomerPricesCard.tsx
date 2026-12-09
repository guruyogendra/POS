import { useMutation, useQueries, useQuery } from '@tanstack/react-query'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { FormField } from '@/components/common/FormField'
import { NativeSelect } from '@/components/common/NativeSelect'
import { EmptyState, QueryState } from '@/components/common/QueryState'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useApi } from '@/data/api-context'
import { errorMessage } from '@/data/errors'
import type { CustomerPrice, ProductDetail } from '@/data/models'
import { useAuth } from '@/features/auth/use-auth'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { useOrganizationId } from '@/hooks/use-organization-id'
import { formatCurrency, formatDateTime } from '@/lib/format'

import { MONEY_RE } from './catalog-utils'
import { MasterDialog } from './masters/MasterParts'
import { catalogKeys, useInvalidateCatalog } from './queries'

type Variant = ProductDetail['variants'][number]

/** Pre-agreed prices for specific customers (customers.view to see, pricing.manage to change). */
export function CustomerPricesCard({ variants }: { variants: Variant[] }) {
  const api = useApi()
  const { can } = useAuth()
  const canEdit = can('pricing.manage')
  const [editing, setEditing] = useState<{ variantId: string; existing?: CustomerPrice } | null>(null)
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null)
  const invalidate = useInvalidateCatalog()

  const lists = useQueries({
    queries: variants.map((v) => ({
      queryKey: catalogKeys.customerPrices(v.id),
      queryFn: () => api.customerPrices.list({ variantId: v.id }),
    })),
  })
  const customers = useQuery({ queryKey: ['catalog', 'customers-lookup'], queryFn: () => api.customers.list('', true) })
  const nameOf = new Map((customers.data ?? []).map((c) => [c.id, c.businessName ? `${c.name} (${c.businessName})` : c.name]))
  const skuOf = new Map(variants.map((v) => [v.id, v.sku]))
  const rows = lists.flatMap((q) => q.data ?? [])
  const isLoading = lists.some((q) => q.isLoading)
  const error = lists.find((q) => q.error)?.error

  const remove = useMutation({
    mutationFn: (p: CustomerPrice) => api.customerPrices.remove(p.customerId, p.variantId),
    onSuccess: async () => {
      setConfirmRemove(null)
      await invalidate()
      toast.success('Customer price removed')
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle>Customer-specific prices</CardTitle>
        <CardDescription>
          Pre-agreed prices for particular customers, offered at billing as a negotiated price (minimum-price rules still apply).
          {!canEdit && ' Changing them needs the pricing permission.'}
        </CardDescription>
        {canEdit && variants.length > 0 && (
          <CardAction>
            <Button size="sm" variant="outline" onClick={() => setEditing({ variantId: variants[0]?.id ?? '' })}>
              <Plus aria-hidden /> Add customer price
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent>
        <QueryState isLoading={isLoading} error={error}>
          {rows.length === 0 ? (
            <EmptyState title="No customer-specific prices" description="Everyone pays the normal retail or wholesale price." />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>SKU</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead className="text-right">Price</TableHead>
                  <TableHead>Notes</TableHead>
                  <TableHead>Updated</TableHead>
                  {canEdit && <TableHead className="w-0" />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((p) => {
                  const key = `${p.customerId}|${p.variantId}`
                  return (
                    <TableRow key={key}>
                      <TableCell className="font-mono text-xs">{skuOf.get(p.variantId) ?? '—'}</TableCell>
                      <TableCell>{nameOf.get(p.customerId) ?? 'Customer'}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatCurrency(p.price)}</TableCell>
                      <TableCell className="max-w-64 whitespace-normal text-sm">{p.notes ?? '—'}</TableCell>
                      <TableCell className="text-xs">{formatDateTime(p.updatedAt)}</TableCell>
                      {canEdit && (
                        <TableCell>
                          <div className="flex gap-1">
                            <Button size="sm" variant="ghost" onClick={() => setEditing({ variantId: p.variantId, existing: p })} aria-label={`Edit price for ${nameOf.get(p.customerId) ?? 'customer'}`}>
                              <Pencil aria-hidden /> Edit
                            </Button>
                            {confirmRemove === key ? (
                              <Button size="sm" variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate(p)}>
                                Confirm remove
                              </Button>
                            ) : (
                              <Button size="sm" variant="ghost" onClick={() => setConfirmRemove(key)} aria-label={`Remove price for ${nameOf.get(p.customerId) ?? 'customer'}`}>
                                <Trash2 aria-hidden /> Remove
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      )}
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </QueryState>
      </CardContent>
      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        {editing !== null && (
          <CustomerPriceDialog
            variants={variants}
            initialVariantId={editing.variantId}
            existing={editing.existing}
            existingName={editing.existing ? nameOf.get(editing.existing.customerId) : undefined}
            onDone={() => setEditing(null)}
          />
        )}
      </Dialog>
    </Card>
  )
}

function CustomerPriceDialog({
  variants,
  initialVariantId,
  existing,
  existingName,
  onDone,
}: {
  variants: Variant[]
  initialVariantId: string
  existing?: CustomerPrice
  existingName?: string
  onDone: () => void
}) {
  const api = useApi()
  const organizationId = useOrganizationId()
  const invalidate = useInvalidateCatalog()
  const [variantId, setVariantId] = useState(initialVariantId)
  const [search, setSearch] = useState('')
  const [customerId, setCustomerId] = useState(existing?.customerId ?? '')
  const [price, setPrice] = useState(existing ? String(existing.price) : '')
  const [notes, setNotes] = useState(existing?.notes ?? '')
  const [errors, setErrors] = useState<{ customer?: string; price?: string }>({})
  const debounced = useDebouncedValue(search.trim(), 300)
  const customers = useQuery({
    queryKey: ['catalog', 'customer-search', debounced],
    queryFn: () => api.customers.list(debounced),
    enabled: !existing,
  })
  const variant = variants.find((v) => v.id === variantId)

  const save = useMutation({
    mutationFn: () => api.customerPrices.save(organizationId, { customerId, variantId, price: Number(price.trim()), notes: notes.trim() || null }),
    onSuccess: async () => {
      await invalidate()
      toast.success('Customer price saved')
      onDone()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const next: typeof errors = {}
    if (!customerId) next.customer = 'Choose a customer'
    if (!MONEY_RE.test(price.trim())) next.price = 'Enter an amount of 0 or more, up to 2 decimals'
    setErrors(next)
    if (Object.keys(next).length === 0) save.mutate()
  }

  return (
    <MasterDialog
      title={existing ? 'Edit customer price' : 'Add customer price'}
      description={variant ? `List prices: retail ${formatCurrency(variant.retailPrice)}, wholesale ${formatCurrency(variant.wholesalePrice)}.` : undefined}
      onSubmit={submit}
      pending={save.isPending}
      error={save.error}
    >
      <FormField label="Variant (SKU)" htmlFor="cp-variant">
        <NativeSelect id="cp-variant" value={variantId} onChange={(e) => setVariantId(e.target.value)} disabled={Boolean(existing)}>
          {variants.map((v) => (
            <option key={v.id} value={v.id}>
              {v.sku}
            </option>
          ))}
        </NativeSelect>
      </FormField>
      {existing ? (
        <FormField label="Customer">
          <p className="text-sm">{existingName ?? 'Customer'}</p>
        </FormField>
      ) : (
        <>
          <FormField label="Find customer" htmlFor="cp-customer-search">
            <Input id="cp-customer-search" type="search" placeholder="Name, business, phone or GSTIN" value={search} onChange={(e) => setSearch(e.target.value)} />
          </FormField>
          <FormField label="Customer" htmlFor="cp-customer" error={errors.customer}>
            <NativeSelect id="cp-customer" value={customerId} onChange={(e) => setCustomerId(e.target.value)} aria-invalid={Boolean(errors.customer)}>
              <option value="">{customers.isLoading ? 'Loading…' : 'Choose a customer'}</option>
              {(customers.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.businessName ? ` (${c.businessName})` : ''}
                  {c.phone ? ` · ${c.phone}` : ''}
                </option>
              ))}
            </NativeSelect>
          </FormField>
        </>
      )}
      <FormField label="Price" htmlFor="cp-price" error={errors.price}>
        <Input id="cp-price" inputMode="decimal" placeholder="0.00" value={price} onChange={(e) => setPrice(e.target.value)} aria-invalid={Boolean(errors.price)} />
      </FormField>
      <FormField label="Notes" htmlFor="cp-notes">
        <Input id="cp-notes" placeholder="Optional (max 500 characters)" maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </FormField>
    </MasterDialog>
  )
}
