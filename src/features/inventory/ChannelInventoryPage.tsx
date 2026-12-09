import { useQuery } from '@tanstack/react-query'
import { ArrowLeftRight, Store, Warehouse } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'

import { PageHeader } from '@/components/common/PageHeader'
import { EmptyState, QueryState } from '@/components/common/QueryState'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useApi } from '@/data/api-context'
import type { LocationType } from '@/data/models'
import { useAuth } from '@/features/auth/use-auth'
import { formatStock } from '@/lib/format'
import { cn } from '@/lib/utils'

import { CHANNEL_STYLE } from './channel-style'
import { ChannelSelect } from './ChannelSelect'
import { channelWarehouseId, encodeChannel, filterByChannel, lockChannel, parseChannel, sumStock, type ChannelFilter } from './channels'
import { LowStockTab } from './LowStockTab'
import { MovementsTab } from './MovementsTab'
import { inventoryKeys, useMyLocations } from './queries'
import { RollsTab } from './RollsTab'
import { StockLevelsTab } from './StockLevelsTab'
import { useInventoryActions } from './use-inventory-actions'

const TABS = ['stock', 'rolls', 'movements', 'low-stock'] as const
type Tab = (typeof TABS)[number]

const PAGE: Record<LocationType, { title: string; description: string; none: string; icon: typeof Store }> = {
  retail: {
    title: 'Retail Inventory',
    description: 'Retail shop stock (sold through the retail POS): receiving, counts and damage, movements and low stock.',
    none: 'You have no retail shop locations assigned. Ask the owner to grant location access.',
    icon: Store,
  },
  warehouse: {
    title: 'Warehouse Inventory',
    description: 'Wholesale warehouse stock (sold through the wholesale POS): receiving, counts and damage, movements and low stock.',
    none: 'You have no warehouse locations assigned. Ask the owner to grant location access.',
    icon: Warehouse,
  },
}

function Figure({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-lg font-semibold tabular-nums">{children}</div>
    </div>
  )
}

/**
 * Inventory locked to one channel: retail shops (/inventory/retail) or
 * warehouses (/inventory/warehouse). Rows are already limited by RLS to the
 * caller's locations; the lock only narrows the view.
 */
export function ChannelInventoryPage({ locationType }: { locationType: LocationType }) {
  const api = useApi()
  const { can } = useAuth()
  const page = PAGE[locationType]
  const style = CHANNEL_STYLE[locationType]
  const [params, setParams] = useSearchParams()
  const tabParam = params.get('tab')
  const tab: Tab = TABS.includes(tabParam as Tab) ? (tabParam as Tab) : 'stock'
  const locations = useMyLocations()
  const channelLocations = (locations.data ?? []).filter((l) => l.locationType === locationType)
  const channel = lockChannel(parseChannel(params.get('loc')), locationType, channelLocations)
  const { actions, dialogs, requestTransfer, printLabel } = useInventoryActions({ locationType, directTransfer: false })

  // Same query keys as the tabs below, so these figures cost no extra request.
  const warehouseId = channelWarehouseId(channel)
  const levels = useQuery({ queryKey: inventoryKeys.stockLevels(warehouseId), queryFn: () => api.inventory.stockLevels(warehouseId) })
  const lowStock = useQuery({ queryKey: inventoryKeys.lowStock, queryFn: () => api.reorder.lowStock() })
  const totals = sumStock(filterByChannel(levels.data ?? [], channel))
  const lowCount = filterByChannel(lowStock.data ?? [], channel).length

  const update = (next: { tab?: Tab; channel?: ChannelFilter }) => {
    const t = next.tab ?? tab
    const c = next.channel ?? channel
    const p: Record<string, string> = {}
    if (t !== 'stock') p.tab = t
    if (c.kind === 'location') p.loc = encodeChannel(c)
    setParams(p, { replace: true })
  }

  const Icon = page.icon
  return (
    <>
      <PageHeader title={page.title} description={page.description} actions={actions} />
      <QueryState isLoading={locations.isLoading} error={locations.error} onRetry={() => void locations.refetch()}>
        {channelLocations.length === 0 ? (
          <EmptyState title={`No ${style.label.toLowerCase()} locations`} description={page.none} />
        ) : (
          <>
            <Card className={cn('mb-4 py-0', style.ring)}>
              <CardContent className="flex flex-wrap items-center gap-x-8 gap-y-3 p-4">
                <span className={cn('flex size-10 items-center justify-center rounded-lg', style.icon)}>
                  <Icon className="size-5" aria-hidden />
                </span>
                <Figure label="Fabric on hand">{levels.isSuccess ? formatStock(totals.meters, 'meter') : '—'}</Figure>
                <Figure label="Rolls">{levels.isSuccess ? totals.rolls : '—'}</Figure>
                <Figure label="Pieces on hand">{levels.isSuccess ? formatStock(totals.pieces, 'piece') : '—'}</Figure>
                <Figure label="Below reorder level">
                  <span className={cn(lowCount > 0 && 'text-destructive')}>{lowStock.isSuccess ? lowCount : '—'}</span>
                </Figure>
                {(can('inventory.transfer') || can('transfers.approve') || can('inventory.all_locations')) && (
                  <Button asChild variant="ghost" size="sm" className="ml-auto">
                    <Link to="/inventory/transfers">
                      <ArrowLeftRight aria-hidden /> Stock transfers
                    </Link>
                  </Button>
                )}
              </CardContent>
            </Card>
            <Tabs value={tab} onValueChange={(v) => update({ tab: v as Tab })}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <TabsList>
                  <TabsTrigger value="stock">Stock levels</TabsTrigger>
                  <TabsTrigger value="rolls">Rolls</TabsTrigger>
                  <TabsTrigger value="movements">Movements</TabsTrigger>
                  <TabsTrigger value="low-stock">Low stock</TabsTrigger>
                </TabsList>
                <ChannelSelect value={channel} locationType={locationType} onChange={(c) => update({ channel: c })} />
              </div>
              <TabsContent value="stock" className="mt-2">
                <StockLevelsTab channel={channel} />
              </TabsContent>
              <TabsContent value="rolls" className="mt-2">
                <RollsTab channel={channel} onPrintLabel={printLabel} />
              </TabsContent>
              <TabsContent value="movements" className="mt-2">
                <MovementsTab channel={channel} />
              </TabsContent>
              <TabsContent value="low-stock" className="mt-2">
                <LowStockTab channel={channel} onRequestTransfer={requestTransfer} />
              </TabsContent>
            </Tabs>
          </>
        )}
      </QueryState>
      {dialogs}
    </>
  )
}
