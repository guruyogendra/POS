import { createBrowserRouter, type RouteObject } from 'react-router'

import { ModulePlaceholder } from '@/components/common/ModulePlaceholder'
import { AppShell } from '@/components/layout/AppShell'
import { NAV_ITEMS } from '@/config/navigation'
import { LoginPage } from '@/features/auth/LoginPage'
import { RequireAuth } from '@/features/auth/RequireAuth'
import { SetupPage } from '@/features/auth/SetupPage'
import { customerRoutes } from '@/features/customers/routes'
import { DashboardPage } from '@/features/dashboard/DashboardPage'
import { inventoryRoutes } from '@/features/inventory/routes'
import { productRoutes } from '@/features/products/routes'
import { ProfilePage } from '@/features/profile/ProfilePage'
import { reportRoutes } from '@/features/reports/routes'
import { salesRoutes } from '@/features/sales/routes'
import { settingsRoutes } from '@/features/settings/routes'
import { NotFoundPage } from '@/pages/NotFoundPage'

const plannedRoutes: RouteObject[] = NAV_ITEMS.filter((i) => i.planned).map((item) => ({
  path: item.path.slice(1),
  element: <ModulePlaceholder item={item} />,
}))

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  { path: '/setup', element: <SetupPage /> },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppShell />,
        children: [
          { index: true, element: <DashboardPage /> },
          { path: 'profile', element: <ProfilePage /> },
          ...salesRoutes,
          ...productRoutes,
          ...inventoryRoutes,
          ...customerRoutes,
          ...settingsRoutes,
          ...reportRoutes,
          ...plannedRoutes,
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
])
