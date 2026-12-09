import type { RouteObject } from 'react-router'

import { InvoiceDetailPage, InvoicesPage } from './InvoicesPages'
import { PosLandingPage } from './PosLandingPage'
import { RetailPosPage } from './RetailPosPage'
import { WholesalePosPage } from './WholesalePosPage'

export const salesRoutes: RouteObject[] = [
  { path: 'pos', element: <PosLandingPage /> },
  { path: 'pos/retail', element: <RetailPosPage /> },
  { path: 'pos/wholesale', element: <WholesalePosPage /> },
  { path: 'invoices', element: <InvoicesPage /> },
  { path: 'invoices/:invoiceId', element: <InvoiceDetailPage /> },
]
