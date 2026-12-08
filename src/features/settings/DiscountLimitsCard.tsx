import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'

import { QueryState } from '@/components/common/QueryState'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useApi } from '@/data/api-context'
import { errorMessage } from '@/data/errors'
import { hasPermission, ROLE_LABELS, ROLES, type AppRole } from '@/domain/permissions'
import { useAuth } from '@/features/auth/use-auth'
import { useOrganizationId } from '@/hooks/use-organization-id'
import { formatPercent } from '@/lib/format'

/** Maximum effective discount (vs list price) per role, enforced by the database at billing. */
export function DiscountLimitsCard() {
  const api = useApi()
  const orgId = useOrganizationId()
  const { can } = useAuth()
  const queryClient = useQueryClient()
  const limits = useQuery({ queryKey: ['settings', 'discount-limits'], queryFn: () => api.settings.listDiscountLimits() })
  const [edits, setEdits] = useState<Partial<Record<AppRole, string>>>({})

  const save = useMutation({
    mutationFn: ({ role, value }: { role: AppRole; value: number }) => api.settings.saveDiscountLimit(orgId, role, value),
    onSuccess: async (_d, v) => {
      toast.success(`Limit saved for ${ROLE_LABELS[v.role]}`)
      setEdits((e) => ({ ...e, [v.role]: undefined }))
      await queryClient.invalidateQueries({ queryKey: ['settings', 'discount-limits'] })
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const sellingRoles = ROLES.filter((r) => hasPermission(r, 'sales.create'))
  const current = (role: AppRole) => limits.data?.find((l) => l.role === role)?.maxDiscountPercent ?? null

  return (
    <Card>
      <CardHeader>
        <CardTitle>Discount limits</CardTitle>
        <CardDescription>
          Maximum total discount a role may give compared with the list price (line + bill discounts and negotiated prices). No limit is
          set until you add one. Users who can approve below-minimum prices are not limited.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <QueryState isLoading={limits.isLoading} error={limits.error}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Role</TableHead>
                <TableHead>Current limit</TableHead>
                {can('settings.manage') && <TableHead>New limit (%)</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {sellingRoles.map((role) => {
                const value = edits[role] ?? ''
                const valid = /^\d{1,3}(\.\d{1,2})?$/.test(value) && Number(value) <= 100
                return (
                  <TableRow key={role}>
                    <TableCell>{ROLE_LABELS[role]}</TableCell>
                    <TableCell>{current(role) === null ? <span className="text-muted-foreground">No limit</span> : formatPercent(current(role))}</TableCell>
                    {can('settings.manage') && (
                      <TableCell>
                        <div className="flex max-w-xs gap-2">
                          <Input
                            aria-label={`Discount limit for ${ROLE_LABELS[role]}`}
                            inputMode="decimal"
                            value={value}
                            onChange={(e) => setEdits((s) => ({ ...s, [role]: e.target.value }))}
                          />
                          <Button size="sm" variant="outline" disabled={!valid || save.isPending} onClick={() => save.mutate({ role, value: Number(value) })}>
                            Set
                          </Button>
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </QueryState>
      </CardContent>
    </Card>
  )
}
