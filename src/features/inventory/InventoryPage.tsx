import { ArrowLeftRight, PackagePlus, Plus } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'

import { PageHeader } from '@/components/common/PageHeader'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAuth } from '@/features/auth/use-auth'

import { MovementsTab } from './MovementsTab'
import { ReceivePiecesDialog } from './PieceDialogs'
import { ReceiveRollDialog } from './ReceiveRollDialog'
import { RollLabelDialog, type LabelTarget } from './RollLabel'
import { RollsTab } from './RollsTab'
import { StockLevelsTab } from './StockLevelsTab'
import { TransferDialog } from './TransferDialog'

const TABS = ['rolls', 'stock', 'movements'] as const
type Tab = (typeof TABS)[number]

export function InventoryPage() {
  const { can } = useAuth()
  const [params, setParams] = useSearchParams()
  const tabParam = params.get('tab')
  const tab: Tab = TABS.includes(tabParam as Tab) ? (tabParam as Tab) : 'rolls'
  const [receiveRoll, setReceiveRoll] = useState(false)
  const [receivePieces, setReceivePieces] = useState(false)
  const [transfer, setTransfer] = useState(false)
  const [label, setLabel] = useState<LabelTarget | null>(null)

  return (
    <>
      <PageHeader
        title="Inventory"
        description="Fabric rolls, piece stock and the stock movement journal."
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
              <Button variant="outline" onClick={() => setTransfer(true)}>
                <ArrowLeftRight aria-hidden /> Transfer
              </Button>
            )}
          </div>
        }
      />
      <Tabs value={tab} onValueChange={(v) => setParams(v === 'rolls' ? {} : { tab: v }, { replace: true })}>
        <TabsList>
          <TabsTrigger value="rolls">Rolls</TabsTrigger>
          <TabsTrigger value="stock">Stock levels</TabsTrigger>
          <TabsTrigger value="movements">Movements</TabsTrigger>
        </TabsList>
        <TabsContent value="rolls" className="mt-2">
          <RollsTab onPrintLabel={(roll) => setLabel({ roll })} />
        </TabsContent>
        <TabsContent value="stock" className="mt-2">
          <StockLevelsTab />
        </TabsContent>
        <TabsContent value="movements" className="mt-2">
          <MovementsTab />
        </TabsContent>
      </Tabs>

      <ReceiveRollDialog open={receiveRoll} onOpenChange={setReceiveRoll} onPrintLabel={(rollCode) => setLabel({ rollCode })} />
      <ReceivePiecesDialog open={receivePieces} onOpenChange={setReceivePieces} />
      <TransferDialog open={transfer} onOpenChange={setTransfer} />
      <RollLabelDialog target={label} onClose={() => setLabel(null)} />
    </>
  )
}
