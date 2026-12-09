import type { LocationType } from '@/data/models'

/**
 * Retail vs wholesale colour coding used by the inventory pages and the
 * dashboard (same accents as the POS screens): emerald = retail shop,
 * indigo = wholesale warehouse.
 */
export const CHANNEL_STYLE: Record<LocationType, { label: string; accent: string; icon: string; ring: string; text: string }> = {
  retail: {
    label: 'Retail shop',
    accent: 'bg-emerald-500',
    icon: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-200',
    ring: 'ring-emerald-300/70 dark:ring-emerald-800',
    text: 'text-emerald-700 dark:text-emerald-300',
  },
  warehouse: {
    label: 'Warehouse',
    accent: 'bg-indigo-500',
    icon: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-200',
    ring: 'ring-indigo-300/70 dark:ring-indigo-800',
    text: 'text-indigo-700 dark:text-indigo-300',
  },
}
