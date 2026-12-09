import { useSearchParams } from 'react-router'

import { PageHeader } from '@/components/common/PageHeader'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

import { ChannelSelect } from './ChannelSelect'
import { encodeChannel, parseChannel, type ChannelFilter } from './channels'
import { LowStockTab } from './LowStockTab'
import { MovementsTab } from './MovementsTab'
import { RollsTab } from './RollsTab'
import { StockLevelsTab } from './StockLevelsTab'
import { TransfersTab } from './TransfersTab'
import { useInventoryActions } from './use-inventory-actions'

const TABS = ['rolls', 'stock', 'movements', 'transfers', 'low-stock'] as const
type Tab = (typeof TABS)[number]

/** Combined view of every accessible location (/inventory). The sidebar links to the retail / warehouse / transfers pages. */
export function InventoryPage() {
  const [params, setParams] = useSearchParams()
  const tabParam = params.get('tab')
  const tab: Tab = TABS.includes(tabParam as Tab) ? (tabParam as Tab) : 'rolls'
  const channel = parseChannel(params.get('loc'))
  const { actions, dialogs, openTransfer, requestTransfer, printLabel } = useInventoryActions()

  const update = (next: { tab?: Tab; channel?: ChannelFilter }) => {
    const t = next.tab ?? tab
    const loc = encodeChannel(next.channel ?? channel)
    const p: Record<string, string> = {}
    if (t !== 'rolls') p.tab = t
    if (loc) p.loc = loc
    setParams(p, { replace: true })
  }

  return (
    <>
      <PageHeader title="Inventory" description="All my locations: retail shop and warehouse rolls, piece stock, movements and transfers." actions={actions} />
      <Tabs value={tab} onValueChange={(v) => update({ tab: v as Tab })}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList>
            <TabsTrigger value="rolls">Rolls</TabsTrigger>
            <TabsTrigger value="stock">Stock levels</TabsTrigger>
            <TabsTrigger value="movements">Movements</TabsTrigger>
            <TabsTrigger value="transfers">Transfers</TabsTrigger>
            <TabsTrigger value="low-stock">Low stock</TabsTrigger>
          </TabsList>
          <ChannelSelect value={channel} onChange={(c) => update({ channel: c })} />
        </div>
        <TabsContent value="rolls" className="mt-2">
          <RollsTab channel={channel} onPrintLabel={printLabel} />
        </TabsContent>
        <TabsContent value="stock" className="mt-2">
          <StockLevelsTab channel={channel} />
        </TabsContent>
        <TabsContent value="movements" className="mt-2">
          <MovementsTab channel={channel} />
        </TabsContent>
        <TabsContent value="transfers" className="mt-2">
          <TransfersTab channel={channel} onOpen={openTransfer} />
        </TabsContent>
        <TabsContent value="low-stock" className="mt-2">
          <LowStockTab channel={channel} onRequestTransfer={requestTransfer} />
        </TabsContent>
      </Tabs>
      {dialogs}
    </>
  )
}
