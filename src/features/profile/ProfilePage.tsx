import { useState } from 'react'
import { toast } from 'sonner'

import { FormField } from '@/components/common/FormField'
import { PageHeader } from '@/components/common/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { useApi } from '@/data/api-context'
import { errorMessage } from '@/data/errors'
import { PERMISSIONS, ROLE_LABELS } from '@/domain/permissions'
import { useAuth } from '@/features/auth/use-auth'

export function ProfilePage() {
  const api = useApi()
  const { profile, refreshProfile } = useAuth()
  const [fullName, setFullName] = useState(profile?.fullName ?? '')
  const [phone, setPhone] = useState(profile?.phone ?? '')
  const [saving, setSaving] = useState(false)
  if (!profile) return null

  const save = async () => {
    if (!fullName.trim()) {
      toast.error('Name is required')
      return
    }
    setSaving(true)
    try {
      await api.profile.updateOwn(profile.userId, { fullName, phone: phone || null })
      await refreshProfile()
      toast.success('Profile updated')
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <PageHeader title="My profile" description={profile.email ?? undefined} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Details</CardTitle>
            <CardDescription>Your role is managed by the owner.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <FormField label="Full name" htmlFor="fullName">
              <Input id="fullName" value={fullName} onChange={(e) => setFullName(e.target.value)} />
            </FormField>
            <FormField label="Phone" htmlFor="phone" hint="Digits, spaces, +, - and brackets">
              <Input id="phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </FormField>
            <div>
              <Button onClick={() => void save()} disabled={saving}>
                Save
              </Button>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Role & permissions</CardTitle>
            <CardDescription>
              <Badge variant="secondary">{ROLE_LABELS[profile.role]}</Badge> in {profile.organizationName}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-1 text-sm">
              {profile.permissions.map((p) => (
                <li key={p} className="flex justify-between gap-4">
                  <span className="text-muted-foreground">{PERMISSIONS[p]}</span>
                  <code className="text-xs">{p}</code>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
    </>
  )
}
