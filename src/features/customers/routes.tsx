import type { RouteObject } from 'react-router'

import { RequirePermission } from '@/features/auth/RequirePermission'

import { CreditOverviewPage } from './CreditOverviewPage'
import { CustomerDetailPage } from './CustomerDetailPage'
import { CustomersPage } from './CustomersPage'
import { PaymentsPage } from './PaymentsPage'

export const customerRoutes: RouteObject[] = [
  {
    path: 'customers',
    element: (
      <RequirePermission anyOf={['customers.view']}>
        <CustomersPage />
      </RequirePermission>
    ),
  },
  {
    path: 'customers/:customerId',
    element: (
      <RequirePermission anyOf={['customers.view']}>
        <CustomerDetailPage />
      </RequirePermission>
    ),
  },
  {
    path: 'credit',
    element: (
      <RequirePermission anyOf={['credit.view']}>
        <CreditOverviewPage />
      </RequirePermission>
    ),
  },
  {
    path: 'payments',
    element: (
      <RequirePermission anyOf={['payments.record', 'payments.verify', 'credit.view']}>
        <PaymentsPage />
      </RequirePermission>
    ),
  },
]
