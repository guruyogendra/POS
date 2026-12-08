import { ChevronDown } from 'lucide-react'
import type { ComponentProps } from 'react'

import { Badge } from '@/components/ui/badge'
import type { PaymentStatus } from '@/data/models'

import { PAYMENT_STATUS_LABELS } from './labels'

/** Native <select> styled like the shadcn inputs (accessible, works with autofill and automation). */
export function NativeSelect({ className, children, ...props }: ComponentProps<'select'>) {
  return (
    <div className={`relative ${className ?? ''}`}>
      <select
        {...props}
        className="h-8 w-full min-w-0 appearance-none rounded-lg border border-input bg-transparent py-1 pr-8 pl-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive dark:bg-input/30"
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
    </div>
  )
}

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  if (status === 'confirmed') {
    return <Badge className="bg-emerald-600 text-white dark:bg-emerald-700">{PAYMENT_STATUS_LABELS.confirmed}</Badge>
  }
  if (status === 'rejected') return <Badge variant="destructive">{PAYMENT_STATUS_LABELS.rejected}</Badge>
  return (
    <Badge variant="outline" className="border-amber-500 text-amber-700 dark:text-amber-400">
      {PAYMENT_STATUS_LABELS.pending_verification} — not paid yet
    </Badge>
  )
}
