import { useQuery } from '@tanstack/react-query'
import { Printer } from 'lucide-react'
import { useMemo } from 'react'
import { createPortal } from 'react-dom'

import { QueryState } from '@/components/common/QueryState'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useApi } from '@/data/api-context'
import type { Roll } from '@/data/models'
import { formatDate, formatStock } from '@/lib/format'

import { encodeCode39 } from './code39'
import { indiaDate, inventoryKeys } from './queries'

/** Code 39 barcode as inline SVG (scales to its container width). */
export function Code39Barcode({ value, height = 60, className }: { value: string; height?: number; className?: string }) {
  const symbol = useMemo(() => encodeCode39(value), [value])
  return (
    <svg
      role="img"
      aria-label={`Code 39 barcode for ${value}`}
      viewBox={`0 0 ${symbol.width} ${height}`}
      preserveAspectRatio="none"
      className={className}
      shapeRendering="crispEdges"
      data-testid="code39"
    >
      <rect x={0} y={0} width={symbol.width} height={height} fill="#fff" />
      {symbol.bars.map((b) => (
        <rect key={b.x} x={b.x} y={0} width={b.width} height={height} fill="#000" />
      ))}
    </svg>
  )
}

function LabelBody({ roll }: { roll: Roll }) {
  return (
    <div className="mx-auto flex w-[90mm] max-w-full flex-col gap-1.5 rounded-md border border-black bg-white p-3 text-black">
      <div className="flex items-baseline justify-between gap-2">
        <p className="truncate text-sm font-semibold">{roll.productName}</p>
        <p className="shrink-0 font-mono text-xs">{roll.sku}</p>
      </div>
      <Code39Barcode value={roll.rollCode} className="h-16 w-full" />
      <p className="text-center font-mono text-base font-semibold tracking-[0.2em]">{roll.rollCode}</p>
      <div className="flex justify-between gap-2 text-xs">
        <span>
          Length: <strong>{formatStock(roll.remainingLength, 'meter')}</strong>
          {roll.remainingLength !== roll.originalLength && <> of {formatStock(roll.originalLength, 'meter')}</>}
        </span>
        <span>Received: {formatDate(indiaDate(roll.receivedAt))}</span>
      </div>
    </div>
  )
}

const PRINT_CSS = `
@media print {
  body > *:not(.roll-label-print) { display: none !important; }
  body { background: #fff !important; }
  @page { margin: 8mm; }
}`

export type LabelTarget = { roll: Roll } | { rollCode: string }

function useLabelRoll(target: LabelTarget | null) {
  const api = useApi()
  const code = target && 'rollCode' in target ? target.rollCode : null
  const q = useQuery({
    queryKey: inventoryKeys.rolls({ search: code ?? '', limit: 20 }),
    queryFn: () => api.inventory.listRolls({ search: code ?? '', limit: 20 }),
    enabled: code !== null,
  })
  if (!target) return { roll: null, isLoading: false, error: null }
  if ('roll' in target) return { roll: target.roll, isLoading: false, error: null }
  const roll = q.data?.find((r) => r.rollCode === code) ?? null
  return { roll, isLoading: q.isLoading, error: q.error ?? (q.data && !roll ? new Error(`Roll ${code} not found`) : null) }
}

/** Preview + print dialog for a roll label. Printing hides the rest of the app. */
export function RollLabelDialog({ target, onClose }: { target: LabelTarget | null; onClose: () => void }) {
  const { roll, isLoading, error } = useLabelRoll(target)
  return (
    <Dialog open={target !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Roll label</DialogTitle>
          <DialogDescription>Code 39 barcode — scan with any standard barcode scanner.</DialogDescription>
        </DialogHeader>
        <QueryState isLoading={isLoading} error={error}>
          {roll && <LabelBody roll={roll} />}
        </QueryState>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button onClick={() => window.print()} disabled={!roll}>
            <Printer aria-hidden /> Print label
          </Button>
        </DialogFooter>
        {roll &&
          createPortal(
            <div className="roll-label-print hidden print:block">
              <style>{PRINT_CSS}</style>
              <LabelBody roll={roll} />
            </div>,
            document.body,
          )}
      </DialogContent>
    </Dialog>
  )
}
