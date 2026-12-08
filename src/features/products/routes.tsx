import type { RouteObject } from 'react-router'

import { ModulePlaceholder } from '@/components/common/ModulePlaceholder'
import { NAV_ITEMS } from '@/config/navigation'

// Placeholder — replaced by the catalogue feature implementation.
export const productRoutes: RouteObject[] = [{ path: 'products', element: <ModulePlaceholder item={NAV_ITEMS.find((i) => i.path === '/products')!} /> }]
