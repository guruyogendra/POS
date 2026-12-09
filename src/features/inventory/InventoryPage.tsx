import { ArrowLeftRight, PackagePlus, Plus, Send } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'

import { PageHeader } from '@/components/common/PageHeader'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAuth } from '@/features/auth/use-auth'

import { ChannelSelect } from './ChannelSelect'
import { encodeChannel, parseChannel, type ChannelFilter } from './channels'
import { LowStockTab } from './LowStockTab'
import { MovementsTab } from './MovementsTab'
import { ReceivePiecesDialog } from './PieceDialogs'
import { ReceiveRollDialog } from './ReceiveRollDialog'
import { RollLabelDialog, type LabelTarget } from './RollLabel'
import { RollsTab } from './RollsTab'
import { StockLevelsTab } from './StockLevelsTab'
import { TransferDetailSheet } from './TransferDetailSheet'
import { TransferDialog } from './TransferDialog'
import { TransferRequestDialog, type TransferRequestPrefill } from './TransferRequestDialog'
import { TransfersTab } from './TransfersTab'

const TABS = ['rolls', 'stock', 'movements', 'transfers', 'low-stock'] as const
type Tab = (typeof TABS)[number]

export function InventoryPage() {
  const { can } = useAuth()
  const [params, setParams] = useSearchParams()
  const tabParam = params.get('tab')
  const tab: Tab = TABS.includes(tabParam as Tab) ? (tabParam as Tab) : 'rolls'
  const channel = parseChannel(params.get('loc'))
  const [receiveRoll, setReceiveRoll] = useState(false)
  const [receivePieces, setReceivePieces] = useState(false)
  const [directTransfer, setDirectTransfer] = useState(false)
  const [request, setRequest] = useState<TransferRequestPrefill | null>(null)
  const [openTransfer, setOpenTransfer] = useState<string | null>(null)
  const [label, setLabel] = useState<LabelTarget | null>(null)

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
      <PageHeader
        title="Inventory"
        description="Retail shop and warehouse stock: rolls, piece stock, movements and transfers."
        actions={
          <div className="flex flex-wrap gap-2">
            {can('inventory.receive') && (
              <>
                <Button onClick={() => setReceiveRoll(true)}>
                  <Plus aria-hidden /> Receive roll
                </Button>
                <Button variant="outline" onClick={() => setReceivePieces(true)}>
                  <PackagePlus aria-hidden /> Receive pieces
                </Button>
              </>
            )}
            {can('inventory.transfer') && (
              <Button variant="outline" onClick={() => setRequest({})}>
                <Send aria-hidden /> New transfer request
              </Button>
            )}
            {can('transfers.approve') && (
              <Button variant="outline" onClick={() => setDirectTransfer(true)} title="Moves stock immediately, without approval">
                <ArrowLeftRight aria-hidden /> Direct transfer
              </Button>
            )}
          </div>
        }
      />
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
          <RollsTab channel={channel} onPrintLabel={(roll) => setLabel({ roll })} />
        </TabsContent>
        <TabsContent value="stock" className="mt-2">
          <StockLevelsTab channel={channel} />
        </TabsContent>
        <TabsContent value="movements" className="mt-2">
          <MovementsTab channel={channel} />
        </TabsContent>
        <TabsContent value="transfers" className="mt-2">
          <TransfersTab channel={channel} onOpen={setOpenTransfer} />
        </TabsContent>
        <TabsContent value="low-stock" className="mt-2">
          <LowStockTab channel={channel} onRequestTransfer={setRequest} />
        </TabsContent>
      </Tabs>

      <ReceiveRollDialog open={receiveRoll} onOpenChange={setReceiveRoll} onPrintLabel={(rollCode) => setLabel({ rollCode })} />
      <ReceivePiecesDialog open={receivePieces} onOpenChange={setReceivePieces} />
      <TransferDialog open={directTransfer} onOpenChange={setDirectTransfer} />
      <TransferRequestDialog prefill={request} onClose={() => setRequest(null)} onCreated={setOpenTransfer} />
      <TransferDetailSheet transferId={openTransfer} onClose={() => setOpenTransfer(null)} />
      <RollLabelDialog target={label} onClose={() => setLabel(null)} />
    </>
  )
}
