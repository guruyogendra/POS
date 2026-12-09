import { ChevronRight } from 'lucide-react'
import { useEffect } from 'react'
import { useSearchParams } from 'react-router'

import { PageHeader } from '@/components/common/PageHeader'

import { ChannelSelect } from './ChannelSelect'
import { encodeChannel, parseChannel } from './channels'
import { TRANSFER_STATUS_LABELS } from './transfers'
import { TransfersTab } from './TransfersTab'
import { TransferStatusBadge } from './ui'
import { useInventoryActions } from './use-inventory-actions'

const FLOW = ['requested', 'approved', 'dispatched', 'received'] as const

/** Stock transfers between locations: request → approve → dispatch → receive (/inventory/transfers). `?open=<id>` opens one. */
export function TransfersPage() {
  const [params, setParams] = useSearchParams()
  const channel = parseChannel(params.get('loc'))
  const { actions, dialogs, openTransfer } = useInventoryActions({ receive: false })
  const openId = params.get('open')

  useEffect(() => {
    if (!openId) return
    openTransfer(openId)
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.delete('open')
        return next
      },
      { replace: true },
    )
  }, [openId, openTransfer, setParams])

  return (
    <>
      <PageHeader
        title="Stock Transfers"
        description="Move stock between warehouses and retail shops. Stock leaves the source on dispatch and arrives at the destination on receipt."
        actions={actions}
      />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <ol className="flex flex-wrap items-center gap-1.5 text-sm" aria-label={`Workflow: ${FLOW.map((s) => TRANSFER_STATUS_LABELS[s]).join(', ')}`}>
          {FLOW.map((s, i) => (
            <li key={s} className="flex items-center gap-1.5">
              {i > 0 && <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden />}
              <TransferStatusBadge status={s} />
            </li>
          ))}
        </ol>
        <ChannelSelect value={channel} onChange={(c) => setParams(encodeChannel(c) ? { loc: encodeChannel(c) } : {}, { replace: true })} />
      </div>
      <TransfersTab channel={channel} onOpen={openTransfer} />
      {dialogs}
    </>
  )
}
