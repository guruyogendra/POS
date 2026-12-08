import { Lock } from 'lucide-react'
import type { ReactNode } from 'react'

import type { Permission } from '@/data/models'

import { useAuth } from './use-auth'

/** Hides a page/section unless the user has ANY of the given permissions (UI only; DB enforces too). */
export function RequirePermission({ anyOf, children }: { anyOf: Permission[]; children: ReactNode }) {
  const { can } = useAuth()
  if (anyOf.some(can)) return <>{children}</>
  return (
    <div className="flex flex-col items-center gap-2 py-16 text-center text-muted-foreground">
      <Lock className="size-8" aria-hidden />
      <p>You do not have permission to view this page.</p>
    </div>
  )
}
