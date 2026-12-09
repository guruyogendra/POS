import type { RouteObject } from 'react-router'

import { RequirePermission } from '@/features/auth/RequirePermission'

import { ReportsPage } from './ReportsPage'

export const reportRoutes: RouteObject[] = [
  {
    path: 'reports',
    element: (
      <RequirePermission anyOf={['reports.view', 'inventory.view']}>
        <ReportsPage />
      </RequirePermission>
    ),
  },
]
