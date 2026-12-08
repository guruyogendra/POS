import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import type { SessionUser } from '@/data/auth-port'
import { useApi } from '@/data/api-context'
import { errorMessage } from '@/data/errors'
import type { Permission, Profile } from '@/data/models'

import { AuthContext, type AuthContextValue, type AuthStatus } from './auth-context'

export function AuthProvider({ children }: { children: ReactNode }) {
  const api = useApi()
  const queryClient = useQueryClient()
  const [status, setStatus] = useState<AuthStatus>('loading')
  const [session, setSession] = useState<SessionUser | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** Increments per resolve() call so stale async results are ignored. */
  const loadSeq = useRef(0)
  /** Identity of the last resolved user (undefined = not resolved yet). */
  const resolvedUserId = useRef<string | null | undefined>(undefined)

  const resolve = useCallback(
    async (user: SessionUser | null) => {
      const seq = ++loadSeq.current
      resolvedUserId.current = user?.userId ?? null
      setSession(user)
      setError(null)
      if (!user) {
        setProfile(null)
        setStatus('signed_out')
        queryClient.clear()
        return
      }
      setStatus('loading')
      try {
        const p = await api.profile.load()
        if (seq !== loadSeq.current) return
        if (p) {
          setProfile(p)
          setStatus('ready')
          return
        }
        setProfile(null)
        const needsBootstrap = await api.profile.needsBootstrap()
        if (seq !== loadSeq.current) return
        setStatus(needsBootstrap ? 'needs_bootstrap' : 'no_profile')
      } catch (e) {
        if (seq !== loadSeq.current) return
        setError(errorMessage(e))
        setStatus('error')
      }
    },
    [api, queryClient],
  )

  useEffect(() => {
    let active = true
    api.auth
      .getSession()
      .then((user) => {
        if (active) void resolve(user)
      })
      .catch((e) => {
        if (!active) return
        setError(errorMessage(e))
        setStatus('error')
      })
    const unsubscribe = api.auth.onChange((user) => {
      // Token refreshes keep the same user: only reload the profile on identity change.
      if (resolvedUserId.current === (user?.userId ?? null)) return
      void resolve(user)
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [api, resolve])

  const signInWithPassword = useCallback(
    async (email: string, password: string) => {
      try {
        await api.auth.signInWithPassword(email, password)
        await resolve(await api.auth.getSession())
        return { error: null }
      } catch (e) {
        return { error: errorMessage(e) }
      }
    },
    [api, resolve],
  )

  const signOut = useCallback(async () => {
    await api.auth.signOut()
    await resolve(null)
  }, [api, resolve])

  const refreshProfile = useCallback(async () => {
    await resolve(await api.auth.getSession())
  }, [api, resolve])

  const permissionSet = useMemo(() => new Set(profile?.permissions ?? []), [profile])
  const can = useCallback((p: Permission) => permissionSet.has(p), [permissionSet])

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      session,
      profile,
      error,
      isPreview: api.auth.kind === 'preview',
      signInWithPassword,
      signOut,
      refreshProfile,
      can,
    }),
    [status, session, profile, error, api, signInWithPassword, signOut, refreshProfile, can],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
