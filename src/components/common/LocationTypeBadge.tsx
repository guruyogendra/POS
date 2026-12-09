import { Badge } from '@/components/ui/badge'
import type { LocationType } from '@/data/models'
import { cn } from '@/lib/utils'

import { LOCATION_TYPE_LABELS } from './location-type'

const LOCATION_TYPE_CLASS: Record<LocationType, string> = {
  retail: 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200',
  warehouse: 'border-indigo-300 bg-indigo-50 text-indigo-800 dark:border-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-200',
}

/** Retail shop / Warehouse marker shown next to every location. null = location not visible to this user. */
export function LocationTypeBadge({ type, className }: { type: LocationType | null | undefined; className?: string }) {
  if (!type) return null
  return (
    <Badge variant="outline" className={cn('font-normal', LOCATION_TYPE_CLASS[type], className)} data-location-type={type}>
      {LOCATION_TYPE_LABELS[type]}
    </Badge>
  )
}
