import { zodResolver } from '@hookform/resolvers/zod'
import { FlaskConical } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { z } from 'zod'

import { FullPageLoader } from '@/components/common/FullPageLoader'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { APP_NAME } from '@/config/app'
import { ROLE_LABELS } from '@/domain/permissions'

import { PREVIEW_LOGINS } from './preview-logins'
import { useAuth } from './use-auth'

const loginSchema = z.object({
  email: z.email({ error: 'Enter a valid email address' }),
  password: z.string().min(1, { error: 'Password is required' }),
})

type LoginValues = z.infer<typeof loginSchema>

export function LoginPage() {
  const { status, isPreview, signInWithPassword } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [formError, setFormError] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({ resolver: zodResolver(loginSchema) })

  const from = (location.state as { from?: string } | null)?.from ?? '/'

  if (status === 'loading') return <FullPageLoader />
  if (status === 'ready') return <Navigate to={from} replace />
  if (status === 'needs_bootstrap') return <Navigate to="/setup" replace />

  const onSubmit = async (values: LoginValues) => {
    setFormError(null)
    const { error } = await signInWithPassword(values.email, values.password)
    if (error) {
      setFormError(error)
      return
    }
    navigate(from, { replace: true })
  }

  return (
    <div className="flex min-h-svh items-center justify-center bg-muted/40 p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-xl">{APP_NAME}</CardTitle>
          <CardDescription>{isPreview ? 'Development preview' : 'Sign in with your staff account.'}</CardDescription>
        </CardHeader>
        <CardContent>
          {isPreview ? (
            <div className="grid gap-3">
              <Alert>
                <FlaskConical />
                <AlertTitle>Development preview</AlertTitle>
                <AlertDescription>
                  Sample data in your browser. No real authentication and no Supabase connection. Pick a role to explore.
                </AlertDescription>
              </Alert>
              {(import.meta.env.DEV ? PREVIEW_LOGINS : []).map((u) => (
                <Button key={u.email} variant="outline" className="justify-between" onClick={() => void onSubmit({ email: u.email, password: 'preview' })}>
                  <span>{ROLE_LABELS[u.role]}</span>
                  <span className="text-xs text-muted-foreground">{u.email}</span>
                </Button>
              ))}
              {formError && <p role="alert" className="text-sm text-destructive">{formError}</p>}
            </div>
          ) : (
            <form className="grid gap-4" onSubmit={handleSubmit(onSubmit)} noValidate>
              <div className="grid gap-2">
                <Label htmlFor="email">Email</Label>
                <Input id="email" type="email" autoComplete="username" {...register('email')} />
                {errors.email && <p className="text-sm text-destructive">{errors.email.message}</p>}
              </div>
              <div className="grid gap-2">
                <Label htmlFor="password">Password</Label>
                <Input id="password" type="password" autoComplete="current-password" {...register('password')} />
                {errors.password && <p className="text-sm text-destructive">{errors.password.message}</p>}
              </div>
              {formError && (
                <p role="alert" className="text-sm text-destructive">
                  {formError}
                </p>
              )}
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? 'Signing in…' : 'Sign in'}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
