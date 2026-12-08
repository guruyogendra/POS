import { Navigate, Outlet, useLocation } from 'react-router'

import { FullPageLoader } from '@/components/common/FullPageLoader'

import { NoAccessPage } from './NoAccessPage'
import { useAuth } from './use-auth'

export function RequireAuth() {
  const { status, error } = useAuth()
  const location = useLocation()

  switch (status) {
    case 'loading':
      return <FullPageLoader />
    case 'signed_out':
      return <Navigate to="/login" replace state={{ from: location.pathname }} />
    case 'needs_bootstrap':
      return <Navigate to="/setup" replace />
    case 'no_profile':
      return <NoAccessPage reason="Your login is not linked to a staff profile yet. Ask the owner to add you as a staff member." />
    case 'error':
      return <NoAccessPage reason={error ?? 'Could not load your profile.'} />
    default:
      return <Outlet />
  }
}
