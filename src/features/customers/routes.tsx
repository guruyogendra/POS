import type { RouteObject } from 'react-router'

import { ModulePlaceholder } from '@/components/common/ModulePlaceholder'
import { NAV_ITEMS } from '@/config/navigation'

const item = (path: string) => NAV_ITEMS.find((i) => i.path === path)!

// Placeholder — replaced by the customers/credit/payments feature implementation.
export const customerRoutes: RouteObject[] = [
  { path: 'customers', element: <ModulePlaceholder item={item('/customers')} /> },
  { path: 'credit', element: <ModulePlaceholder item={item('/credit')} /> },
  { path: 'payments', element: <ModulePlaceholder item={item('/payments')} /> },
]
