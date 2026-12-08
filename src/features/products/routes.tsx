import type { RouteObject } from 'react-router'

import { RequirePermission } from '@/features/auth/RequirePermission'

import { CatalogMastersPage } from './CatalogMastersPage'
import { ProductDetailPage } from './ProductDetailPage'
import { EditProductPage, NewProductPage } from './ProductFormPage'
import { ProductListPage } from './ProductListPage'

// Paths are relative (spread into the app shell's children). Static segments
// ('new', 'masters') rank above ':productId' in React Router's matcher.
export const productRoutes: RouteObject[] = [
  {
    path: 'products',
    children: [
      {
        index: true,
        element: (
          <RequirePermission anyOf={['catalog.view']}>
            <ProductListPage />
          </RequirePermission>
        ),
      },
      {
        path: 'masters',
        element: (
          <RequirePermission anyOf={['catalog.view']}>
            <CatalogMastersPage />
          </RequirePermission>
        ),
      },
      {
        path: 'new',
        element: (
          <RequirePermission anyOf={['catalog.manage']}>
            <NewProductPage />
          </RequirePermission>
        ),
      },
      {
        path: ':productId',
        element: (
          <RequirePermission anyOf={['catalog.view']}>
            <ProductDetailPage />
          </RequirePermission>
        ),
      },
      {
        path: ':productId/edit',
        element: (
          <RequirePermission anyOf={['catalog.manage']}>
            <EditProductPage />
          </RequirePermission>
        ),
      },
    ],
  },
]
