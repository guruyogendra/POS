import { useMutation, useQuery } from '@tanstack/react-query'
import { AlertTriangle, ArrowLeft, Check, X } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'

import { PageHeader } from '@/components/common/PageHeader'
import { EmptyState, QueryState } from '@/components/common/QueryState'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useApi } from '@/data/api-context'
import { errorMessage } from '@/data/errors'
import type { CatalogItem, PriceSuggestion } from '@/data/models'
import { useAuth } from '@/features/auth/use-auth'
import { formatCurrency, formatDateTime } from '@/lib/format'

import { MONEY_RE, TIER_LABELS } from './catalog-utils'
import { catalogKeys, useInvalidateCatalog } from './queries'

const ITEMS_FILTER = { includeInactive: true, limit: 10000 }

/** Pending price suggestions (e.g. from CSV import). They are NOT live until approved here (pricing.manage). */
export function PriceApprovalsPage() {
  const api = useApi()
  const { can } = useAuth()
  const canReview = can('pricing.manage')
  const invalidate = useInvalidateCatalog()
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [edited, setEdited] = useState<Record<string, string>>({})

  const suggestions = useQuery({ queryKey: catalogKeys.priceSuggestions, queryFn: () => api.priceSuggestions.list('pending') })
  const items = useQuery({ queryKey: catalogKeys.items(ITEMS_FILTER), queryFn: () => api.catalog.listItems(ITEMS_FILTER) })
  const itemOf = new Map<string, CatalogItem>((items.data ?? []).map((i) => [i.variantId, i]))
  const rows = suggestions.data ?? []

  const review = useMutation({
    mutationFn: async (actions: { s: PriceSuggestion; approve: boolean; price?: number }[]) => {
      let done = 0
      const failures: string[] = []
      for (const a of actions) {
        try {
          await api.priceSuggestions.review(a.s.id, a.approve, a.price)
          done++
        } catch (e) {
          failures.push(`${itemOf.get(a.s.variantId)?.sku ?? 'Variant'} ${TIER_LABELS[a.s.tier]}: ${errorMessage(e)}`)
        }
      }
      return { done, failures, approve: actions.every((a) => a.approve) }
    },
    onSuccess: async ({ done, failures, approve }) => {
      setSelected(new Set())
      await invalidate()
      if (done) toast.success(`${done} suggestion(s) ${approve ? 'approved — prices are now live' : 'reviewed'}`)
      for (const f of failures) toast.error(f)
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const editedPrice = (s: PriceSuggestion): { value?: number; error?: string } => {
    const raw = edited[s.id]?.trim()
    if (raw === undefined || raw === '') return {}
    return MONEY_RE.test(raw) ? { value: Number(raw) } : { error: 'Invalid amount' }
  }
  const toggle = (id: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id))

  return (
    <>
      <PageHeader
        title="Price approvals"
        description="Suggested prices waiting for the owner. Approving publishes the price; rejecting discards it."
        actions={
          <Button asChild variant="outline">
            <Link to="/products">
              <ArrowLeft aria-hidden /> Products
            </Link>
          </Button>
        }
      />

      <Alert className="mb-4 border-amber-500/50 text-amber-900 dark:text-amber-200" role="note">
        <AlertTriangle aria-hidden />
        <AlertTitle>NEEDS OWNER CONFIRMATION — suggested prices are not live</AlertTitle>
        <AlertDescription>
          Billing keeps using the current live price until a suggestion is approved.
          {!canReview && ' You can view suggestions; approving or rejecting needs the pricing permission.'}
        </AlertDescription>
      </Alert>

      <QueryState isLoading={suggestions.isLoading || items.isLoading} error={suggestions.error ?? items.error} onRetry={() => void suggestions.refetch()}>
        {rows.length === 0 ? (
          <EmptyState title="No pending suggestions" description="Suggested prices from CSV imports appear here for approval." />
        ) : (
          <>
            {canReview && (
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <span className="text-sm text-muted-foreground">{selected.size} selected</span>
                <Button
                  size="sm"
                  disabled={selected.size === 0 || review.isPending}
                  onClick={() => review.mutate(rows.filter((r) => selected.has(r.id)).map((s) => ({ s, approve: true })))}
                >
                  <Check aria-hidden /> Approve selected as suggested
                </Button>
              </div>
            )}
            <Card className="py-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    {canReview && (
                      <TableHead className="w-0">
                        <input
                          type="checkbox"
                          aria-label="Select all suggestions"
                          className="size-4 accent-primary"
                          checked={allSelected}
                          onChange={(e) => setSelected(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())}
                        />
                      </TableHead>
                    )}
                    <TableHead>Product / SKU</TableHead>
                    <TableHead>Tier</TableHead>
                    <TableHead className="text-right">Suggested</TableHead>
                    <TableHead className="text-right">Current live</TableHead>
                    <TableHead>Source / notes</TableHead>
                    {canReview && <TableHead>Approve with price</TableHead>}
                    {canReview && <TableHead className="w-0">Actions</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((s) => {
                    const item = itemOf.get(s.variantId)
                    const live = item ? (s.tier === 'retail' ? item.retailPrice : item.wholesalePrice) : null
                    const ep = editedPrice(s)
                    return (
                      <TableRow key={s.id}>
                        {canReview && (
                          <TableCell>
                            <input
                              type="checkbox"
                              aria-label={`Select ${item?.sku ?? 'suggestion'} ${TIER_LABELS[s.tier]}`}
                              className="size-4 accent-primary"
                              checked={selected.has(s.id)}
                              onChange={(e) => toggle(s.id, e.target.checked)}
                            />
                          </TableCell>
                        )}
                        <TableCell className="max-w-64">
                          {item ? (
                            <Link to={`/products/${item.productId}`} className="font-medium hover:underline">
                              {item.productName}
                            </Link>
                          ) : (
                            <span className="text-muted-foreground">Unknown variant</span>
                          )}
                          <div className="font-mono text-xs text-muted-foreground">{item?.sku}</div>
                        </TableCell>
                        <TableCell>{TIER_LABELS[s.tier]}</TableCell>
                        <TableCell className="text-right font-medium tabular-nums">{formatCurrency(s.suggestedPrice)}</TableCell>
                        <TableCell className="text-right tabular-nums">{live === null ? <span className="text-muted-foreground">Not set</span> : formatCurrency(live)}</TableCell>
                        <TableCell className="max-w-64 text-sm whitespace-normal">
                          {s.source}
                          {s.notes && <div className="text-xs text-muted-foreground">{s.notes}</div>}
                          <div className="text-xs text-muted-foreground">{formatDateTime(s.createdAt)}</div>
                        </TableCell>
                        {canReview && (
                          <TableCell>
                            <Input
                              className="h-8 w-28"
                              inputMode="decimal"
                              placeholder={String(s.suggestedPrice)}
                              aria-label={`Edited price for ${item?.sku ?? 'suggestion'} ${TIER_LABELS[s.tier]}`}
                              aria-invalid={Boolean(ep.error)}
                              value={edited[s.id] ?? ''}
                              onChange={(e) => setEdited((m) => ({ ...m, [s.id]: e.target.value }))}
                            />
                            {ep.error && <div className="text-xs text-destructive">{ep.error}</div>}
                          </TableCell>
                        )}
                        {canReview && (
                          <TableCell>
                            <div className="flex gap-1">
                              <Button
                                size="sm"
                                disabled={review.isPending || Boolean(ep.error)}
                                onClick={() => review.mutate([{ s, approve: true, price: ep.value }])}
                                aria-label={`Approve ${item?.sku ?? ''} ${TIER_LABELS[s.tier]}`}
                              >
                                <Check aria-hidden /> {ep.value !== undefined ? 'Approve edited' : 'Approve'}
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={review.isPending}
                                onClick={() => review.mutate([{ s, approve: false }])}
                                aria-label={`Reject ${item?.sku ?? ''} ${TIER_LABELS[s.tier]}`}
                              >
                                <X aria-hidden /> Reject
                              </Button>
                            </div>
                          </TableCell>
                        )}
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </Card>
            <p className="mt-2 text-xs text-muted-foreground">{rows.length} pending suggestion(s)</p>
          </>
        )}
      </QueryState>
    </>
  )
}
