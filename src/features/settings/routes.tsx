import type { RouteObject } from 'react-router'

import { ModulePlaceholder } from '@/components/common/ModulePlaceholder'
import { NAV_ITEMS } from '@/config/navigation'

export const settingsRoutes: RouteObject[] = [
  { path: 'settings', element: <ModulePlaceholder item={NAV_ITEMS.find((i) => i.path === '/settings')!} /> },
]
