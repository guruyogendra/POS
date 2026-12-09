import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MapPin, UserPlus } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { FormField } from '@/components/common/FormField'
import { NativeSelect } from '@/components/common/NativeSelect'
import { QueryState } from '@/components/common/QueryState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useApi } from '@/data/api-context'
import { errorMessage } from '@/data/errors'
import type { StaffMember } from '@/data/models'
import { ROLE_LABELS, ROLES, isAppRole, type AppRole } from '@/domain/permissions'
import { useAuth } from '@/features/auth/use-auth'

import { useStaffLocations } from './staff-locations'
import { StaffLocationsCell, StaffLocationsDialog, StaffLocationsHelp } from './StaffLocations'

export function StaffCard() {
  const api = useApi()
  const { can, profile, isPreview } = useAuth()
  const queryClient = useQueryClient()
  const staff = useQuery({ queryKey: ['settings', 'staff'], queryFn: () => api.staff.list() })
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState({ email: '', fullName: '', role: 'cashier' as AppRole })
  const [error, setError] = useState<string | null>(null)
  const canManage = can('users.manage')
  const locations = useStaffLocations()
  const [editingLocations, setEditingLocations] = useState<StaffMember | null>(null)

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['settings', 'staff'] })
  const add = useMutation({
    mutationFn: () => api.staff.add(form.email.trim(), form.fullName.trim(), form.role),
    onSuccess: async () => {
      toast.success('Staff member added')
      setAdding(false)
      setForm({ email: '', fullName: '', role: 'cashier' })
      await invalidate()
    },
    onError: (e) => setError(errorMessage(e)),
  })
  const update = useMutation({
    mutationFn: (v: { userId: string; role: AppRole; isActive: boolean }) => api.staff.update(v.userId, v.role, v.isActive),
    onSuccess: async () => {
      toast.success('Staff member updated')
      await invalidate()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div>
          <CardTitle>Staff & roles</CardTitle>
          <CardDescription>
            Staff sign in with Supabase Auth accounts. Invite the person in the Supabase dashboard (Authentication → Users) first, then
            add them here with a role. Roles control what each person can see and do; the database enforces them.
          </CardDescription>
        </div>
        {canManage && (
          <Button size="sm" onClick={() => { setError(null); setAdding(true) }}>
            <UserPlus /> Add staff
          </Button>
        )}
      </CardHeader>
      <CardContent>
        <QueryState isLoading={staff.isLoading} error={staff.error} onRetry={() => void staff.refetch()}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Locations</TableHead>
                <TableHead>Active</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {staff.data?.map((m) => (
                <TableRow key={m.userId}>
                  <TableCell>
                    {m.fullName} {m.userId === profile?.userId && <Badge variant="outline">You</Badge>}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{m.email}</TableCell>
                  <TableCell>
                    {canManage ? (
                      <NativeSelect
                        aria-label={`Role for ${m.fullName}`}
                        className="max-w-44"
                        value={m.role}
                        disabled={update.isPending}
                        onChange={(e) => isAppRole(e.target.value) && update.mutate({ userId: m.userId, role: e.target.value, isActive: m.isActive })}
                      >
                        {ROLES.map((r) => (
                          <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                        ))}
                      </NativeSelect>
                    ) : (
                      ROLE_LABELS[m.role]
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-1">
                      <StaffLocationsCell member={m} data={locations} />
                      {canManage && (m.role === 'manager' || m.role === 'warehouse_staff' || m.role === 'cashier') && (
                        <Button size="sm" variant="ghost" aria-label={`Locations for ${m.fullName}`} onClick={() => setEditingLocations(m)}>
                          <MapPin /> Locations
                        </Button>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Switch
                      aria-label={`Active: ${m.fullName}`}
                      checked={m.isActive}
                      disabled={!canManage || update.isPending}
                      onCheckedChange={(v) => update.mutate({ userId: m.userId, role: m.role, isActive: v })}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </QueryState>
        <StaffLocationsHelp />
      </CardContent>

      <StaffLocationsDialog member={editingLocations} data={locations} onClose={() => setEditingLocations(null)} />

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add staff member</DialogTitle>
            <DialogDescription>
              {isPreview
                ? 'Development preview: only the seeded preview logins exist, so adding a new person will fail here.'
                : 'The email must belong to an existing Supabase Auth user (invite them in the Supabase dashboard first).'}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <FormField label="Login email" htmlFor="staffEmail">
              <Input id="staffEmail" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </FormField>
            <FormField label="Full name" htmlFor="staffName">
              <Input id="staffName" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
            </FormField>
            <FormField label="Role" htmlFor="staffRole">
              <NativeSelect id="staffRole" value={form.role} onChange={(e) => isAppRole(e.target.value) && setForm({ ...form, role: e.target.value })}>
                {ROLES.map((r) => (
                  <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                ))}
              </NativeSelect>
            </FormField>
            {error && <p className="text-sm text-destructive">{error}</p>}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAdding(false)}>Cancel</Button>
            <Button disabled={add.isPending || !form.email.includes('@') || !form.fullName.trim()} onClick={() => add.mutate()}>
              Add
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
