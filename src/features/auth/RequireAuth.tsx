import { Navigate, Outlet, useLocation } from 'react-router'

import { FullPageLoader } from '@/components/common/FullPageLoader'

import { useAuth } from './use-auth'

export function RequireAuth() {
  const { session, isLoading } = useAuth()
  const location = useLocation()

  if (isLoading) return <FullPageLoader />
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  return <Outlet />
}
