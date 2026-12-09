import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useApi } from '@/data/api-context'
import { errorMessage } from '@/data/errors'
import type { StaffMember } from '@/data/models'
import { ROLE_LABELS } from '@/domain/permissions'

import { locationScope, staffLocationKeys, type StaffLocationsData } from './staff-locations'

const typeLabel = (t: 'warehouse' | 'retail') => (t === 'retail' ? 'Retail shop' : 'Warehouse')

/** Badges describing what locations a staff member can access. */
export function StaffLocationsCell({ member, data }: { member: StaffMember; data: StaffLocationsData }) {
  const scope = locationScope(member.role)
  if (scope === 'all') return <Badge variant="secondary">All locations</Badge>
  if (scope === 'all-read-only') return <Badge variant="secondary">All locations (read-only)</Badge>
  const assigned = data.access
    .filter((a) => a.userId === member.userId)
    .map((a) => data.locations.find((l) => l.id === a.warehouseId))
    .filter((l) => l !== undefined)
    // cashier assignments to warehouses would be ignored by the database
    .filter((l) => scope !== 'retail-auto' || l.locationType === 'retail')
  return (
    <>
      {scope === 'retail-auto' && <Badge variant="secondary">All retail shops</Badge>}
      {scope === 'assigned' && assigned.length === 0 && !data.isLoading && (
        <Badge variant="destructive" title="This person cannot see any stock until a location is assigned">
          No locations assigned
        </Badge>
      )}
      {assigned.map((l) => (
        <Badge key={l.id} variant="outline" title={typeLabel(l.locationType)}>
          {l.name}
          <span className="text-muted-foreground"> · {l.locationType === 'retail' ? 'Retail' : 'Warehouse'}</span>
        </Badge>
      ))}
    </>
  )
}

export function StaffLocationsHelp() {
  return (
    <div className="mt-4 rounded-md border bg-muted/30 p-3 text-sm text-muted-foreground">
      <p className="font-medium text-foreground">Location access</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">
        <li>Owner sees every location.</li>
        <li>Accountants see every location (read-only).</li>
        <li>Cashiers automatically see all retail shop locations — no assignment needed, and they cannot be given warehouses.</li>
        <li>Managers and warehouse staff see only the locations assigned to them here.</li>
      </ul>
      <p className="mt-1">The database enforces these rules for stock, transfers and reports.</p>
    </div>
  )
}

export function StaffLocationsDialog({ member, data, onClose }: { member: StaffMember | null; data: StaffLocationsData; onClose: () => void }) {
  return (
    <Dialog open={member !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        {member && <StaffLocationsForm key={member.userId} member={member} data={data} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

function StaffLocationsForm({ member, data, onClose }: { member: StaffMember; data: StaffLocationsData; onClose: () => void }) {
  const api = useApi()
  const queryClient = useQueryClient()
  const isCashier = member.role === 'cashier'
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(data.access.filter((a) => a.userId === member.userId).map((a) => a.warehouseId)),
  )
  const allowed = (type: 'warehouse' | 'retail') => !isCashier || type === 'retail'
  const save = useMutation({
    mutationFn: () => {
      // Never send warehouse ids for a cashier (the server would reject them).
      const ids = data.locations.filter((l) => selected.has(l.id) && allowed(l.locationType)).map((l) => l.id)
      return api.locations.setAccess(member.userId, ids)
    },
    onSuccess: async () => {
      toast.success(`Locations updated for ${member.fullName}`)
      onClose()
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: staffLocationKeys.access }),
        queryClient.invalidateQueries({ queryKey: ['reports'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      ])
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const toggle = (id: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })

  return (
    <>
      <DialogHeader>
        <DialogTitle>Locations for {member.fullName}</DialogTitle>
        <DialogDescription>
          {ROLE_LABELS[member.role]}.{' '}
          {isCashier
            ? 'Cashiers already see all retail shop locations; extra assignments are optional and warehouses cannot be assigned.'
            : 'This person can see and work with stock only at the locations ticked here.'}
        </DialogDescription>
      </DialogHeader>
      {data.error ? (
        <p className="text-sm text-destructive">{errorMessage(data.error)}</p>
      ) : data.locations.length === 0 ? (
        <p className="text-sm text-muted-foreground">{data.isLoading ? 'Loading…' : 'No locations exist yet. Add them under Warehouses.'}</p>
      ) : (
        <ul className="grid gap-2" aria-label="Locations">
          {data.locations.map((l) => {
            const disabled = !allowed(l.locationType)
            const id = `loc-${l.id}`
            return (
              <li key={l.id} className="flex items-center gap-3 rounded-md border p-2">
                <input
                  id={id}
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={selected.has(l.id) && !disabled}
                  disabled={disabled || save.isPending}
                  onChange={(e) => toggle(l.id, e.target.checked)}
                />
                <label htmlFor={id} className={`flex flex-1 flex-wrap items-center gap-2 text-sm ${disabled ? 'text-muted-foreground' : ''}`}>
                  <span className="font-medium">{l.name}</span>
                  <span className="font-mono text-xs text-muted-foreground">{l.code}</span>
                  <Badge variant={l.locationType === 'retail' ? 'secondary' : 'outline'}>{typeLabel(l.locationType)}</Badge>
                  {!l.isActive && <Badge variant="outline">Inactive</Badge>}
                  {disabled && <span className="text-xs">(not allowed for cashiers)</span>}
                </label>
              </li>
            )
          })}
        </ul>
      )}
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={save.isPending || data.isLoading || Boolean(data.error)} onClick={() => save.mutate()}>
          Save locations
        </Button>
      </DialogFooter>
    </>
  )
}
