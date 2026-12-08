import type { RouteObject } from 'react-router'

import { InvoiceDetailPage, InvoicesPage } from './InvoicesPages'
import { PosPage } from './PosPage'

export const salesRoutes: RouteObject[] = [
  { path: 'pos', element: <PosPage /> },
  { path: 'invoices', element: <InvoicesPage /> },
  { path: 'invoices/:invoiceId', element: <InvoiceDetailPage /> },
]
