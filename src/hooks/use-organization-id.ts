import { useAuth } from '@/features/auth/use-auth'

/** The signed-in user's organization id (pages are only rendered once the profile is ready). */
export function useOrganizationId(): string {
  const { profile } = useAuth()
  if (!profile) throw new Error('useOrganizationId requires a loaded profile')
  return profile.organizationId
}
