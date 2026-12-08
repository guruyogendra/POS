import { ShieldAlert } from 'lucide-react'

import { Button } from '@/components/ui/button'

import { useAuth } from './use-auth'

export function NoAccessPage({ reason }: { reason: string }) {
  const { signOut, session } = useAuth()
  return (
    <div className="flex min-h-svh items-center justify-center p-6">
      <div className="max-w-md space-y-4 rounded-xl border bg-card p-6 text-center shadow-sm">
        <ShieldAlert className="mx-auto size-10 text-muted-foreground" aria-hidden />
        <h1 className="text-lg font-semibold">No access</h1>
        <p className="text-sm text-muted-foreground">{reason}</p>
        {session?.email && <p className="text-xs text-muted-foreground">Signed in as {session.email}</p>}
        <Button variant="outline" onClick={() => void signOut()}>
          Sign out
        </Button>
      </div>
    </div>
  )
}
