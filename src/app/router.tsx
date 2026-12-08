import { createBrowserRouter } from 'react-router'

import { ModulePlaceholder } from '@/components/common/ModulePlaceholder'
import { AppShell } from '@/components/layout/AppShell'
import { NAV_ITEMS } from '@/config/navigation'
import { LoginPage } from '@/features/auth/LoginPage'
import { RequireAuth } from '@/features/auth/RequireAuth'
import { DashboardPage } from '@/features/dashboard/DashboardPage'
import { NotFoundPage } from '@/pages/NotFoundPage'

// Modules not yet implemented render a placeholder. Replace each entry with the
// real feature route (lazy-loaded) as it is built.
const placeholderRoutes = NAV_ITEMS.filter((item) => item.path !== '/').map((item) => ({
  path: item.path,
  element: <ModulePlaceholder item={item} />,
}))

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppShell />,
        children: [
          { index: true, element: <DashboardPage /> },
          ...placeholderRoutes,
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
])
