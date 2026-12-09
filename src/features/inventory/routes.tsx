import type { RouteObject } from 'react-router'

import { STOCK_TRANSFER_PERMISSIONS, WAREHOUSE_INVENTORY_PERMISSIONS } from '@/config/navigation'
import { RequirePermission } from '@/features/auth/RequirePermission'

import { ChannelInventoryPage } from './ChannelInventoryPage'
import { InventoryPage } from './InventoryPage'
import { SuppliersPage } from './SuppliersPage'
import { TransfersPage } from './TransfersPage'
import { WarehousesPage } from './WarehousesPage'

export const inventoryRoutes: RouteObject[] = [
  {
    // Combined view of every accessible location (kept for existing links).
    path: 'inventory',
    element: (
      <RequirePermission anyOf={['inventory.view']}>
        <InventoryPage />
      </RequirePermission>
    ),
  },
  {
    path: 'inventory/retail',
    element: (
      <RequirePermission anyOf={['inventory.view']}>
        <ChannelInventoryPage key="retail" locationType="retail" />
      </RequirePermission>
    ),
  },
  {
    path: 'inventory/warehouse',
    element: (
      <RequirePermission anyOf={WAREHOUSE_INVENTORY_PERMISSIONS}>
        <ChannelInventoryPage key="warehouse" locationType="warehouse" />
      </RequirePermission>
    ),
  },
  {
    path: 'inventory/transfers',
    element: (
      <RequirePermission anyOf={STOCK_TRANSFER_PERMISSIONS}>
        <TransfersPage />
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
