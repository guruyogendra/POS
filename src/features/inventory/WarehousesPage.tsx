import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'

import { FormField } from '@/components/common/FormField'
import { NativeSelect } from '@/components/common/NativeSelect'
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
import type { Warehouse } from '@/data/models'
import { useAuth } from '@/features/auth/use-auth'
import { useOrganizationId } from '@/hooks/use-organization-id'
import { formatStock } from '@/lib/format'

import { LOCATION_TYPE_LABELS } from './channels'
import { inventoryKeys, useMyLocations, useWarehouses, warehouseKeys } from './queries'
import { FormError, LocationTypeBadge } from './ui'

const schema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_-]{1,20}$/, { error: '1–20 characters: A–Z, 0–9, _ and -' }),
  name: z.string().trim().min(1, { error: 'Required' }).max(120, { error: 'At most 120 characters' }),
  address: z.string().trim().max(500, { error: 'At most 500 characters' }),
  isActive: z.boolean(),
  locationType: z.enum(['warehouse', 'retail']),
})
type Values = z.input<typeof schema>
type Output = z.output<typeof schema>

interface Summary {
  meters: number
  rolls: number
  pieces: number
}

export function WarehousesPage() {
  const api = useApi()
  const { can } = useAuth()
  const canManage = can('warehouses.manage')
  const warehouses = useWarehouses()
  const levels = useQuery({
    queryKey: inventoryKeys.stockLevels(),
    queryFn: () => api.inventory.stockLevels(),
    enabled: can('inventory.view'),
  })
  const summary = new Map<string, Summary>()
  for (const l of levels.data ?? []) {
    const s = summary.get(l.warehouseId) ?? { meters: 0, rolls: 0, pieces: 0 }
    if (l.uom === 'meter') {
      s.meters += l.quantity
      s.rolls += l.rollCount ?? 0
    } else s.pieces += l.quantity
    summary.set(l.warehouseId, s)
  }
  const mine = useMyLocations()
  const accessible = new Set((mine.data ?? []).map((l) => l.id))
  const [editing, setEditing] = useState<Warehouse | 'new' | null>(null)

  return (
    <>
      <PageHeader
        title="Warehouses"
        description="Retail shops (stock for the retail POS) and warehouses/godowns (wholesale stock)."
        actions={
          canManage && (
            <Button onClick={() => setEditing('new')}>
              <Plus aria-hidden /> Add location
            </Button>
          )
        }
      />
      <QueryState isLoading={warehouses.isLoading} error={warehouses.error} onRetry={() => void warehouses.refetch()}>
        {warehouses.data?.length === 0 ? (
          <EmptyState title="No locations yet" description="Add at least one retail shop or warehouse to receive stock." />
        ) : (
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Code</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead className="hidden md:table-cell">Address</TableHead>
                  <TableHead>Status</TableHead>
                  {can('inventory.view') && (
                    <>
                      <TableHead className="text-right">Rolls</TableHead>
                      <TableHead className="text-right">Fabric (m)</TableHead>
                      <TableHead className="text-right">Pieces</TableHead>
                    </>
                  )}
                  {canManage && (
                    <TableHead className="text-right">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {warehouses.data?.map((w) => {
                  const s = summary.get(w.id)
                  return (
                    <TableRow key={w.id} data-code={w.code}>
                      <TableCell className="font-mono font-medium">{w.code}</TableCell>
                      <TableCell>{w.name}</TableCell>
                      <TableCell>
                        <LocationTypeBadge type={w.locationType} />
                      </TableCell>
                      <TableCell className="hidden max-w-72 truncate text-muted-foreground md:table-cell">{w.address ?? '—'}</TableCell>
                      <TableCell>{w.isActive ? <Badge variant="secondary">Active</Badge> : <Badge variant="outline">Inactive</Badge>}</TableCell>
                      {can('inventory.view') && (
                        <>
                          {accessible.has(w.id) ? (
                            <>
                              <TableCell className="text-right tabular-nums">{s?.rolls ?? 0}</TableCell>
                              <TableCell className="text-right tabular-nums">{formatStock(s?.meters ?? 0, 'meter')}</TableCell>
                              <TableCell className="text-right tabular-nums">{formatStock(s?.pieces ?? 0, 'piece')}</TableCell>
                            </>
                          ) : (
                            <TableCell colSpan={3} className="text-right text-xs text-muted-foreground">
                              No stock access
                            </TableCell>
                          )}
                        </>
                      )}
                      {canManage && (
                        <TableCell className="text-right">
                          <Button size="sm" variant="ghost" onClick={() => setEditing(w)} aria-label={`Edit warehouse ${w.code}`}>
                            <Pencil aria-hidden /> Edit
                          </Button>
                        </TableCell>
                      )}
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </QueryState>
      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-md">
          {editing && (
            <WarehouseForm key={editing === 'new' ? 'new' : editing.id} warehouse={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}

function WarehouseForm({ warehouse, onClose }: { warehouse: Warehouse | null; onClose: () => void }) {
  const api = useApi()
  const qc = useQueryClient()
  const organizationId = useOrganizationId()
  const form = useForm<Values, unknown, Output>({
    resolver: zodResolver(schema),
    defaultValues: {
      code: warehouse?.code ?? '',
      name: warehouse?.name ?? '',
      address: warehouse?.address ?? '',
      isActive: warehouse?.isActive ?? true,
      locationType: warehouse?.locationType ?? 'warehouse',
    },
  })
  const errors = form.formState.errors
  const mutation = useMutation({
    mutationFn: (v: Output) => api.warehouses.save(organizationId, { id: warehouse?.id, code: v.code, name: v.name, address: v.address || null, isActive: v.isActive, locationType: v.locationType }),
    onSuccess: async () => {
      toast.success(warehouse ? 'Location updated' : 'Location added')
      await Promise.all([qc.invalidateQueries({ queryKey: warehouseKeys.all }), qc.invalidateQueries({ queryKey: ['inventory'] })])
      onClose()
    },
  })
  return (
    <form onSubmit={form.handleSubmit((v) => mutation.mutate(v))} noValidate className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{warehouse ? `Edit ${warehouse.code}` : 'Add location'}</DialogTitle>
        <DialogDescription>Codes appear on transfers and reports.</DialogDescription>
      </DialogHeader>
      <FormField label="Code" htmlFor="wh-code" hint="e.g. MAIN, GODOWN-2" error={errors.code?.message}>
        <Input id="wh-code" className="font-mono uppercase" maxLength={20} autoComplete="off" aria-invalid={!!errors.code} {...form.register('code')} />
      </FormField>
      <FormField label="Name" htmlFor="wh-name" error={errors.name?.message}>
        <Input id="wh-name" autoComplete="off" aria-invalid={!!errors.name} {...form.register('name')} />
      </FormField>
      <FormField
        label="Type"
        htmlFor="wh-type"
        hint="Retail shop stock is sold at the retail POS; warehouse stock is wholesale. Staff access is assigned per location in Settings."
      >
        <NativeSelect id="wh-type" {...form.register('locationType')}>
          {(['warehouse', 'retail'] as const).map((t) => (
            <option key={t} value={t}>
              {t === 'retail' ? LOCATION_TYPE_LABELS.retail : `${LOCATION_TYPE_LABELS.warehouse} (godown / wholesale)`}
            </option>
          ))}
        </NativeSelect>
      </FormField>
      <FormField label="Address" htmlFor="wh-address" error={errors.address?.message}>
        <Textarea id="wh-address" rows={2} {...form.register('address')} />
      </FormField>
      <div className="flex items-center gap-2">
        <Controller
          control={form.control}
          name="isActive"
          render={({ field }) => <Switch id="wh-active" checked={field.value} onCheckedChange={field.onChange} />}
        />
        <Label htmlFor="wh-active">Active</Label>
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
