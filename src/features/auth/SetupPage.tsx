import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Navigate } from 'react-router'
import { z } from 'zod'

import { FullPageLoader } from '@/components/common/FullPageLoader'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useApi } from '@/data/api-context'
import { errorMessage } from '@/data/errors'

import { useAuth } from './use-auth'

const schema = z.object({
  organizationName: z.string().trim().min(1, { error: 'Required' }).max(200),
  ownerFullName: z.string().trim().min(1, { error: 'Required' }).max(120),
})

/** First-run setup: creates the organization and makes the signed-in user its owner. */
export function SetupPage() {
  const api = useApi()
  const { status, refreshProfile, signOut, session } = useAuth()
  const [error, setError] = useState<string | null>(null)
  const { register, handleSubmit, formState } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) })

  if (status === 'loading') return <FullPageLoader />
  if (status === 'signed_out') return <Navigate to="/login" replace />
  if (status === 'ready') return <Navigate to="/" replace />
  if (status !== 'needs_bootstrap') return <Navigate to="/" replace />

  const onSubmit = handleSubmit(async (values) => {
    setError(null)
    try {
      await api.profile.bootstrap(values.organizationName, values.ownerFullName)
      await refreshProfile()
    } catch (e) {
      setError(errorMessage(e))
    }
  })

  return (
    <div className="flex min-h-svh items-center justify-center bg-muted/40 p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>First-time setup</CardTitle>
          <CardDescription>
            Create the business and make <strong>{session?.email}</strong> its owner. This can only be done once. Business details,
            GST registration and tax rates are entered afterwards in Settings.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="grid gap-4" onSubmit={onSubmit} noValidate>
            <div className="grid gap-2">
              <Label htmlFor="org">Business name</Label>
              <Input id="org" {...register('organizationName')} />
              {formState.errors.organizationName && <p className="text-sm text-destructive">{formState.errors.organizationName.message}</p>}
            </div>
            <div className="grid gap-2">
              <Label htmlFor="owner">Your full name</Label>
              <Input id="owner" {...register('ownerFullName')} />
              {formState.errors.ownerFullName && <p className="text-sm text-destructive">{formState.errors.ownerFullName.message}</p>}
            </div>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <div className="flex gap-2">
              <Button type="submit" disabled={formState.isSubmitting}>Create business</Button>
              <Button type="button" variant="ghost" onClick={() => void signOut()}>Sign out</Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
