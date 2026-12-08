import { createContext } from 'react'

import type { SessionUser } from '@/data/auth-port'
import type { Permission, Profile } from '@/data/models'

export type AuthStatus = 'loading' | 'signed_out' | 'needs_bootstrap' | 'no_profile' | 'ready' | 'error'

export type AuthContextValue = {
  status: AuthStatus
  session: SessionUser | null
  profile: Profile | null
  error: string | null
  isPreview: boolean
  signInWithPassword: (email: string, password: string) => Promise<{ error: string | null }>
  signOut: () => Promise<void>
  refreshProfile: () => Promise<void>
  /** UI-only permission check. The database enforces the same rules (RLS + functions). */
  can: (permission: Permission) => boolean
}

export const AuthContext = createContext<AuthContextValue | null>(null)
