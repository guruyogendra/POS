import { Badge } from '@/components/ui/badge'
import type { LocationType } from '@/data/models'
import { cn } from '@/lib/utils'

import { LOCATION_TYPE_LABELS } from './location-type'

const LOCATION_TYPE_CLASS: Record<LocationType, string> = {
  retail: 'border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-700 dark:bg-teal-950/40 dark:text-teal-200',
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
