import type { ReactNode } from 'react'

import { LocationTypeBadge } from '@/components/common/LocationTypeBadge'
import { Badge } from '@/components/ui/badge'
import type { LocationType, RollStatus, StockMovementType, TransferStatus } from '@/data/models'
import { cn } from '@/lib/utils'

import { MOVEMENT_LABELS, ROLL_STATUS_LABELS } from './labels'
import { TRANSFER_STATUS_LABELS } from './transfers'


const ROLL_STATUS_CLASS: Record<RollStatus, string> = {
  available: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200',
  remnant: 'bg-amber-100 text-amber-900 ring-1 ring-amber-400 dark:bg-amber-900/40 dark:text-amber-100',
  depleted: 'bg-muted text-muted-foreground',
  damaged: 'bg-destructive/10 text-destructive',
  in_transit: 'bg-sky-100 text-sky-900 dark:bg-sky-900/40 dark:text-sky-100',
}

export function RollStatusBadge({ status }: { status: RollStatus }) {
  return <Badge className={ROLL_STATUS_CLASS[status]}>{ROLL_STATUS_LABELS[status]}</Badge>
}

/** Location name with its type badge; unknown (inaccessible) locations show as "Other location". */
export function LocationCell({ name, type }: { name: string | null | undefined; type: LocationType | null | undefined }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span>{name ?? <span className="text-muted-foreground">Other location</span>}</span>
      <LocationTypeBadge type={type} />
    </span>
  )
}

const TRANSFER_STATUS_CLASS: Record<TransferStatus, string> = {
  requested: 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100',
  approved: 'bg-blue-100 text-blue-900 dark:bg-blue-900/40 dark:text-blue-100',
  dispatched: 'bg-sky-100 text-sky-900 dark:bg-sky-900/40 dark:text-sky-100',
  received: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200',
  rejected: 'bg-destructive/10 text-destructive',
  cancelled: 'bg-muted text-muted-foreground',
}

export function TransferStatusBadge({ status }: { status: TransferStatus }) {
  return (
    <Badge className={TRANSFER_STATUS_CLASS[status]} data-transfer-status={status}>
      {TRANSFER_STATUS_LABELS[status]}
    </Badge>
  )
}

const MOVEMENT_CLASS: Record<StockMovementType, string> = {
  receipt: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200',
  sale: 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200',
  sale_cancel: 'bg-sky-50 text-sky-700 dark:bg-sky-900/20 dark:text-sky-200',
  transfer_out: 'bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200',
  transfer_in: 'bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200',
  adjustment_increase: 'bg-muted text-foreground',
  adjustment_decrease: 'bg-muted text-foreground',
  damage: 'bg-destructive/10 text-destructive',
}

export function MovementTypeBadge({ type }: { type: StockMovementType }) {
  return <Badge className={MOVEMENT_CLASS[type]}>{MOVEMENT_LABELS[type]}</Badge>
}

/** Signed quantity, green for stock in and red for stock out. */
export function SignedDelta({ value, children }: { value: number; children: ReactNode }) {
  return (
    <span className={cn('tabular-nums font-medium', value > 0 ? 'text-emerald-700 dark:text-emerald-400' : value < 0 ? 'text-destructive' : '')}>
      {value > 0 ? '+' : value < 0 ? '−' : ''}
      {children}
    </span>
  )
}

export function RemainingBar({ remaining, original }: { remaining: number; original: number }) {
  const pct = original > 0 ? Math.max(0, Math.min(100, (remaining / original) * 100)) : 0
  return (
    <div
      className="h-1.5 w-20 overflow-hidden rounded-full bg-muted"
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      aria-label="Remaining length"
      title={`${Math.round(pct)}% remaining`}
    >
      <div className={cn('h-full rounded-full', pct < 20 ? 'bg-amber-500' : 'bg-primary')} style={{ width: `${pct}%` }} />
    </div>
  )
}

/** Small toggle button for multi-select filters (aria-pressed). */
export function ToggleChip({ pressed, onToggle, children }: { pressed: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onToggle}
      className={cn(
        'h-8 rounded-full border px-3 text-xs font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
        pressed ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-background text-muted-foreground hover:bg-muted',
      )}
    >
      {children}
    </button>
  )
}

export function FormError({ message }: { message: string | null | undefined }) {
  if (!message) return null
  return (
    <p role="alert" className="text-sm text-destructive">
      {message}
    </p>
  )
}

export { LocationTypeBadge }
