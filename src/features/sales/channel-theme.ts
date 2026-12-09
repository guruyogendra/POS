/** Colour language shared by both POS screens and the dashboard: retail = emerald, wholesale = indigo. */
export const CHANNEL_THEME = {
  retail: {
    banner: 'border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-50',
    chipActive: 'border-emerald-600 bg-emerald-600 text-white',
    accentText: 'text-emerald-700 dark:text-emerald-300',
    button: 'bg-emerald-600 text-white hover:bg-emerald-700',
    ring: 'hover:border-emerald-400',
  },
  wholesale: {
    banner: 'border-indigo-200 bg-indigo-50 text-indigo-950 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-50',
    chipActive: 'border-indigo-600 bg-indigo-600 text-white',
    accentText: 'text-indigo-700 dark:text-indigo-300',
    button: 'bg-indigo-600 text-white hover:bg-indigo-700',
    ring: 'hover:border-indigo-400',
  },
} as const
