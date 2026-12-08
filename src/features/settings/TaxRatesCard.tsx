import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { FormField } from '@/components/common/FormField'
import { EmptyState, QueryState } from '@/components/common/QueryState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useApi } from '@/data/api-context'
import { errorMessage } from '@/data/errors'
import type { TaxRate } from '@/data/models'
import { useAuth } from '@/features/auth/use-auth'
import { useOrganizationId } from '@/hooks/use-organization-id'
import { formatPercent } from '@/lib/format'

type Draft = { id?: string; name: string; rate: string; isActive: boolean }

/** GST rates are entered by the business. The app ships with none. */
export function TaxRatesCard() {
  const api = useApi()
  const orgId = useOrganizationId()
  const { can } = useAuth()
  const queryClient = useQueryClient()
  const rates = useQuery({ queryKey: ['settings', 'tax-rates'], queryFn: () => api.settings.listTaxRates() })
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: (d: Draft) => api.settings.saveTaxRate(orgId, { id: d.id, name: d.name, ratePercent: Number(d.rate), isActive: d.isActive }),
    onSuccess: async () => {
      toast.success('GST rate saved')
      setDraft(null)
      await queryClient.invalidateQueries({ queryKey: ['settings', 'tax-rates'] })
      await queryClient.invalidateQueries({ queryKey: ['catalog'] })
    },
    onError: (e) => setError(errorMessage(e)),
  })

  const submit = () => {
    if (!draft) return
    if (!draft.name.trim()) return setError('Name is required')
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(draft.rate) || Number(draft.rate) > 100) return setError('Rate must be 0–100 with at most 2 decimals')
    setError(null)
    save.mutate(draft)
  }

  const open = (r?: TaxRate) => {
    setError(null)
    setDraft(r ? { id: r.id, name: r.name, rate: String(r.ratePercent), isActive: r.isActive } : { name: '', rate: '', isActive: true })
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div>
          <CardTitle>GST rates</CardTitle>
          <CardDescription>
            Enter the GST rates that apply to your goods (confirm with your tax adviser). Each product is linked to one rate. Billing is
            blocked for products without a rate.
          </CardDescription>
        </div>
        {can('settings.manage') && (
          <Button size="sm" onClick={() => open()}>
            <Plus /> Add rate
          </Button>
        )}
      </CardHeader>
      <CardContent>
        <QueryState isLoading={rates.isLoading} error={rates.error} onRetry={() => void rates.refetch()}>
          {rates.data?.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead className="text-right">Rate</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-12" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rates.data.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>{r.name}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatPercent(r.ratePercent)}</TableCell>
                    <TableCell>{r.isActive ? <Badge variant="secondary">Active</Badge> : <Badge variant="outline">Inactive</Badge>}</TableCell>
                    <TableCell>
                      {can('settings.manage') && (
                        <Button size="icon" variant="ghost" aria-label={`Edit ${r.name}`} onClick={() => open(r)}>
                          <Pencil />
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <EmptyState title="No GST rates configured" description="Add the rates you use before billing." />
          )}
        </QueryState>
      </CardContent>

      <Dialog open={draft !== null} onOpenChange={(o) => !o && setDraft(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{draft?.id ? 'Edit GST rate' : 'Add GST rate'}</DialogTitle>
            <DialogDescription>Changing a rate affects future invoices only; issued invoices keep the rate they were billed at.</DialogDescription>
          </DialogHeader>
          {draft && (
            <div className="grid gap-4">
              <FormField label="Name" htmlFor="taxName" hint="Your label, e.g. how your accountant refers to it">
                <Input id="taxName" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              </FormField>
              <FormField label="Rate (%)" htmlFor="taxRate">
                <Input id="taxRate" inputMode="decimal" value={draft.rate} onChange={(e) => setDraft({ ...draft, rate: e.target.value })} />
              </FormField>
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={draft.isActive} onCheckedChange={(v) => setDraft({ ...draft, isActive: v })} /> Active
              </label>
              {error && <p className="text-sm text-destructive">{error}</p>}
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDraft(null)}>Cancel</Button>
            <Button onClick={submit} disabled={save.isPending}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
