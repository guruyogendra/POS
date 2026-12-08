import type { RouteObject } from 'react-router'

import { ModulePlaceholder } from '@/components/common/ModulePlaceholder'
import { NAV_ITEMS } from '@/config/navigation'

const item = (path: string) => NAV_ITEMS.find((i) => i.path === path)!

// Placeholder — replaced by the inventory feature implementation.
export const inventoryRoutes: RouteObject[] = [
  { path: 'inventory', element: <ModulePlaceholder item={item('/inventory')} /> },
  { path: 'warehouses', element: <ModulePlaceholder item={item('/warehouses')} /> },
  { path: 'suppliers', element: <ModulePlaceholder item={item('/suppliers')} /> },
]
