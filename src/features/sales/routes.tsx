import type { RouteObject } from 'react-router'

import { ModulePlaceholder } from '@/components/common/ModulePlaceholder'
import { NAV_ITEMS } from '@/config/navigation'

const item = (path: string) => NAV_ITEMS.find((i) => i.path === path)!

export const salesRoutes: RouteObject[] = [
  { path: 'pos', element: <ModulePlaceholder item={item('/pos')} /> },
  { path: 'invoices', element: <ModulePlaceholder item={item('/invoices')} /> },
]
