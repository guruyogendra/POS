import { ArrowLeftRight, PackagePlus, Plus, Send } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import type { LocationType, Roll } from '@/data/models'
import { useAuth } from '@/features/auth/use-auth'

import { ReceivePiecesDialog } from './PieceDialogs'
import { ReceiveRollDialog } from './ReceiveRollDialog'
import { RollLabelDialog, type LabelTarget } from './RollLabel'
import { TransferDetailSheet } from './TransferDetailSheet'
import { TransferDialog } from './TransferDialog'
import { TransferRequestDialog, type TransferRequestPrefill } from './TransferRequestDialog'

/**
 * Header actions (receive, transfer request, direct transfer) and the dialogs
 * they open, shared by every inventory page. Buttons follow the role's
 * permissions; the database still checks every action.
 */
export function useInventoryActions({
  locationType,
  receive = true,
  directTransfer = true,
}: {
  /** Restrict receiving to locations of this type. */
  locationType?: LocationType
  receive?: boolean
  directTransfer?: boolean
} = {}) {
  const { can } = useAuth()
  const [receiveRoll, setReceiveRoll] = useState(false)
  const [receivePieces, setReceivePieces] = useState(false)
  const [direct, setDirect] = useState(false)
  const [request, setRequest] = useState<TransferRequestPrefill | null>(null)
  const [openTransfer, setOpenTransfer] = useState<string | null>(null)
  const [label, setLabel] = useState<LabelTarget | null>(null)

  const showReceive = receive && can('inventory.receive')
  const showRequest = can('inventory.transfer')
  const showDirect = directTransfer && can('transfers.approve')

  const actions =
    showReceive || showRequest || showDirect ? (
      <div className="flex flex-wrap gap-2">
        {showReceive && (
          <>
            <Button onClick={() => setReceiveRoll(true)}>
              <Plus aria-hidden /> Receive roll
            </Button>
            <Button variant="outline" onClick={() => setReceivePieces(true)}>
              <PackagePlus aria-hidden /> Receive pieces
            </Button>
          </>
        )}
        {showRequest && (
          <Button variant="outline" onClick={() => setRequest({})}>
            <Send aria-hidden /> New transfer request
          </Button>
        )}
        {showDirect && (
          <Button variant="outline" onClick={() => setDirect(true)} title="Moves stock immediately, without approval">
            <ArrowLeftRight aria-hidden /> Direct transfer
          </Button>
        )}
      </div>
    ) : null

  const dialogs = (
    <>
      <ReceiveRollDialog
        open={receiveRoll}
        onOpenChange={setReceiveRoll}
        locationType={locationType}
        onPrintLabel={(rollCode) => setLabel({ rollCode })}
      />
      <ReceivePiecesDialog open={receivePieces} onOpenChange={setReceivePieces} locationType={locationType} />
      <TransferDialog open={direct} onOpenChange={setDirect} />
      <TransferRequestDialog prefill={request} onClose={() => setRequest(null)} onCreated={setOpenTransfer} />
      <TransferDetailSheet transferId={openTransfer} onClose={() => setOpenTransfer(null)} />
      <RollLabelDialog target={label} onClose={() => setLabel(null)} />
    </>
  )

  return {
    actions,
    dialogs,
    openTransfer: setOpenTransfer,
    requestTransfer: setRequest,
    printLabel: (roll: Roll) => setLabel({ roll }),
  }
}
