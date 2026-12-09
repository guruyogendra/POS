import { useQuery } from '@tanstack/react-query'
import { Plus, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'

import { PageHeader } from '@/components/common/PageHeader'
import { EmptyState, QueryState } from '@/components/common/QueryState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useApi } from '@/data/api-context'
import type { CustomerType } from '@/data/models'
import { useAuth } from '@/features/auth/use-auth'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { formatCurrency } from '@/lib/format'

import { CustomerFormDialog } from './CustomerFormDialog'
import { GstStatusBadge } from './GstStatusBadge'
import { CUSTOMER_TYPE_LABELS } from './labels'
import { keys } from './queries'
import { NativeSelect } from './shared'

export function CustomersPage() {
  const api = useApi()
  const { can } = useAuth()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [type, setType] = useState<'all' | CustomerType>('all')
  const [includeInactive, setIncludeInactive] = useState(false)
  const [adding, setAdding] = useState(false)
  const debounced = useDebouncedValue(search.trim(), 300)

  const customers = useQuery({
    queryKey: keys.customers(debounced, includeInactive),
    queryFn: () => api.customers.list(debounced, includeInactive),
    placeholderData: (prev) => prev,
  })
  // Balances come from the ledger, which needs credit.view (RLS would otherwise return zeros).
  const showBalances = can('credit.view')
  const balances = useQuery({ queryKey: keys.balances, queryFn: () => api.customers.balances(), enabled: showBalances })
  const balanceById = useMemo(() => new Map((balances.data ?? []).map((b) => [b.customerId, b.balance])), [balances.data])

  const rows = (customers.data ?? []).filter((c) => type === 'all' || c.customerType === type)

  return (
    <>
      <PageHeader
        title="Customers"
        description="Retail and wholesale customers, credit terms and balances."
        actions={
          can('customers.manage') && (
            <Button onClick={() => setAdding(true)}>
              <Plus aria-hidden /> Add customer
            </Button>
          )
        }
      />
      <Card>
        <CardContent className="grid gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="relative min-w-60 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                aria-label="Search customers"
                placeholder="Search name, business, phone or GSTIN"
                className="pl-8"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <NativeSelect aria-label="Customer type" className="w-40" value={type} onChange={(e) => setType(e.target.value as typeof type)}>
              <option value="all">All types</option>
              <option value="retail">Retail</option>
              <option value="wholesale">Wholesale</option>
            </NativeSelect>
            <div className="flex h-8 items-center gap-2">
              <input
                id="includeInactive"
                type="checkbox"
                className="size-4 accent-primary"
                checked={includeInactive}
                onChange={(e) => setIncludeInactive(e.target.checked)}
              />
              <Label htmlFor="includeInactive">Include inactive</Label>
            </div>
          </div>

          <QueryState isLoading={customers.isLoading} error={customers.error} onRetry={() => void customers.refetch()}>
            {rows.length === 0 ? (
              <EmptyState
                title={debounced || type !== 'all' ? 'No matching customers' : 'No customers yet'}
                description={debounced ? 'Try a different name, phone number or GSTIN.' : undefined}
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Phone</TableHead>
                    <TableHead>GST</TableHead>
                    <TableHead>Credit</TableHead>
                    {showBalances && <TableHead className="text-right">Balance</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((c) => {
                    const balance = balanceById.get(c.id) ?? 0
                    return (
                      <TableRow key={c.id} className="cursor-pointer" onClick={() => void navigate(`/customers/${c.id}`)}>
                        <TableCell>
                          <Link to={`/customers/${c.id}`} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>
                            {c.name}
                          </Link>
                          {c.businessName && <div className="text-xs text-muted-foreground">{c.businessName}</div>}
                          {!c.isActive && (
                            <Badge variant="outline" className="mt-1">
                              Inactive
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant={c.customerType === 'wholesale' ? 'default' : 'secondary'}>{CUSTOMER_TYPE_LABELS[c.customerType]}</Badge>
                        </TableCell>
                        <TableCell className="tabular-nums">{c.phone ?? '—'}</TableCell>
                        <TableCell>
                          <GstStatusBadge customer={c} />
                          {c.gstin && <div className="mt-1 font-mono text-xs">{c.gstin}</div>}
                        </TableCell>
                        <TableCell>
                          {c.creditAllowed ? (
                            <span>
                              Allowed
                              <span className="block text-xs text-muted-foreground">
                                {c.creditLimit === null ? 'No limit' : `Limit ${formatCurrency(c.creditLimit)}`}
                              </span>
                            </span>
                          ) : (
                            <span className="text-muted-foreground">Cash only</span>
                          )}
                        </TableCell>
                        {showBalances && (
                          <TableCell className={`text-right tabular-nums ${balance > 0 ? 'font-medium' : 'text-muted-foreground'}`}>
                            {balances.isLoading ? '…' : formatCurrency(balance)}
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
      </Card>
      <CustomerFormDialog open={adding} onOpenChange={setAdding} customer={null} onSaved={(id) => void navigate(`/customers/${id}`)} />
    </>
  )
}
