import type { RouteObject } from 'react-router'

import { RequirePermission } from '@/features/auth/RequirePermission'

import { InventoryPage } from './InventoryPage'
import { SuppliersPage } from './SuppliersPage'
import { WarehousesPage } from './WarehousesPage'

export const inventoryRoutes: RouteObject[] = [
  {
    path: 'inventory',
    element: (
      <RequirePermission anyOf={['inventory.view']}>
        <InventoryPage />
      </RequirePermission>
    ),
  },
  {
    path: 'warehouses',
    element: (
      <RequirePermission anyOf={['inventory.view', 'warehouses.manage']}>
        <WarehousesPage />
      </RequirePermission>
    ),
  },
  {
    path: 'suppliers',
    element: (
      <RequirePermission anyOf={['suppliers.view']}>
        <SuppliersPage />
      </RequirePermission>
    ),
  },
]
