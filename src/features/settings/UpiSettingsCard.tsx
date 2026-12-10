import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, Info, QrCode as QrIcon } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

import { FormField } from '@/components/common/FormField'
import { QrCode } from '@/components/common/QrCode'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { useApi } from '@/data/api-context'
import { errorMessage } from '@/data/errors'
import type { BusinessSettings, UpiSettingsInput } from '@/data/models'
import { buildUpiUri, isValidPayeeName, isValidVpa } from '@/domain/upi'
import { useAuth } from '@/features/auth/use-auth'
import { useOrganizationId } from '@/hooks/use-organization-id'

/** Owner-only UPI configuration for dynamic QR codes. Nothing is pre-filled; the UPI ID is never hard-coded. */
export function UpiSettingsCard() {
  const api = useApi()
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api.settings.get() })
  if (!settings.data) return null
  // Keyed on the saved values so the form resets after a save or reload.
  const s = settings.data
  return <UpiSettingsForm key={[s.upiEnabled, s.upiVpa, s.upiPayeeName, s.upiMerchantBusinessName, s.upiMerchantPhone].join('|')} saved={s} />
}

function UpiSettingsForm({ saved }: { saved: BusinessSettings }) {
  const api = useApi()
  const orgId = useOrganizationId()
  const { can } = useAuth()
  const canEdit = can('settings.manage')
  const queryClient = useQueryClient()
  const [form, setForm] = useState<UpiSettingsInput>({
    upiEnabled: saved.upiEnabled,
    upiVpa: saved.upiVpa ?? '',
    upiPayeeName: saved.upiPayeeName ?? '',
    upiMerchantBusinessName: saved.upiMerchantBusinessName ?? '',
    upiMerchantPhone: saved.upiMerchantPhone ?? '',
  })
  /** Set when the test QR is opened (a fresh, clearly marked TEST reference each time). */
  const [testRef, setTestRef] = useState<string | null>(null)

  const vpa = (form.upiVpa ?? '').trim()
  const payee = (form.upiPayeeName ?? '').trim()
  const errors = {
    vpa: vpa && !isValidVpa(vpa) ? 'Enter a UPI ID like name@bank (letters, digits, . _ - before the @)' : null,
    payee: payee && !isValidPayeeName(payee) ? 'Up to 50 letters, digits, spaces and . & \' -' : null,
    phone: form.upiMerchantPhone?.trim() && !/^[0-9+() -]{6,20}$/.test(form.upiMerchantPhone.trim()) ? 'Enter a valid phone number' : null,
    enable: form.upiEnabled && (!vpa || !payee) ? 'Enter the UPI ID and payee name before enabling UPI payments' : null,
  }
  const valid = !Object.values(errors).some(Boolean)

  // Test QR: ₹1.00 with a clear "TEST" note. Built locally — no invoice, payment request or payment is created.
  const testUri = useMemo(() => {
    if (!vpa || !payee || !isValidVpa(vpa) || !isValidPayeeName(payee)) return null
    return buildUpiUri({ vpa, payeeName: payee, amountPaise: 100, note: 'TEST QR - not an invoice', transactionRef: testRef ?? 'TEST00000000' })
  }, [vpa, payee, testRef])
  const showTest = testRef !== null

  const save = useMutation({
    mutationFn: () => api.settings.updateUpi(orgId, { ...form, upiVpa: vpa || null, upiPayeeName: payee || null }),
    onSuccess: async () => {
      toast.success('UPI settings saved')
      await queryClient.invalidateQueries({ queryKey: ['settings'] })
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const set = (patch: Partial<UpiSettingsInput>) => setForm((f) => ({ ...f, ...patch }))

  return (
    <Card data-testid="upi-settings">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          UPI payments
          {saved.upiEnabled ? <Badge variant="secondary">Enabled</Badge> : <Badge variant="outline">Disabled</Badge>}
        </CardTitle>
        <CardDescription>
          Dynamic UPI QR codes on the POS use this UPI ID and the exact amount due on each invoice. A QR only requests a payment: UPI payments stay
          <strong> pending</strong> until the owner, manager or accountant verifies the bank UTR. No payment gateway is connected, so there is no automatic
          confirmation.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {!canEdit && (
          <Alert>
            <AlertDescription>Only the owner can change UPI settings.</AlertDescription>
          </Alert>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="UPI ID (VPA)" htmlFor="upiVpa" error={errors.vpa ?? undefined} hint="Checked for format only — this cannot confirm the account is yours. Scan the test QR with your own phone to check.">
            <Input id="upiVpa" placeholder="merchantname@upi" autoComplete="off" disabled={!canEdit} value={form.upiVpa ?? ''} onChange={(e) => set({ upiVpa: e.target.value.trim() })} />
          </FormField>
          <FormField label="Merchant display name (shown in the payer's app)" htmlFor="upiPayeeName" error={errors.payee ?? undefined}>
            <Input id="upiPayeeName" placeholder="Guru Prasad Textiles" disabled={!canEdit} value={form.upiPayeeName ?? ''} onChange={(e) => set({ upiPayeeName: e.target.value })} />
          </FormField>
          <FormField label="Merchant business name (optional)" htmlFor="upiBusinessName">
            <Input id="upiBusinessName" disabled={!canEdit} value={form.upiMerchantBusinessName ?? ''} onChange={(e) => set({ upiMerchantBusinessName: e.target.value })} />
          </FormField>
          <FormField label="Merchant phone (optional)" htmlFor="upiPhone" error={errors.phone ?? undefined}>
            <Input id="upiPhone" inputMode="tel" disabled={!canEdit} value={form.upiMerchantPhone ?? ''} onChange={(e) => set({ upiMerchantPhone: e.target.value })} />
          </FormField>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3">
          <label className="flex items-center gap-2 text-sm" htmlFor="upiEnabled">
            <Switch id="upiEnabled" checked={form.upiEnabled} disabled={!canEdit} onCheckedChange={(v) => set({ upiEnabled: v })} />
            Accept UPI QR payments on the POS (currency: INR)
          </label>
          {errors.enable && <p className="text-xs text-destructive">{errors.enable}</p>}
        </div>
        {saved.upiVpa && (
          <p className="flex flex-wrap items-center gap-2 text-sm">
            Saved UPI ID: <span className="font-mono">{saved.upiVpa}</span>
            {saved.upiPayeeName && <span className="text-muted-foreground">· {saved.upiPayeeName}</span>}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => void navigator.clipboard?.writeText(saved.upiVpa!).then(() => toast.success('UPI ID copied'))}
            >
              <Copy /> Copy
            </Button>
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {canEdit && (
            <Button type="button" disabled={!valid || save.isPending} onClick={() => save.mutate()}>
              {save.isPending ? 'Saving…' : 'Save UPI settings'}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            disabled={!testUri}
            onClick={() => setTestRef(showTest ? null : `TEST${Date.now().toString(36).toUpperCase()}`.padEnd(12, '0').slice(0, 20))}
          >
            <QrIcon /> {showTest ? 'Hide test QR' : 'Show test QR (₹1.00)'}
          </Button>
        </div>
        {showTest && testUri && (
          <div className="grid justify-items-start gap-2 rounded-md border p-3" data-testid="upi-test-qr">
            <Alert>
              <Info />
              <AlertDescription>
                TEST QR for ₹1.00 — not linked to any invoice and nothing is recorded. Scan it with another phone to check that the payee name and UPI ID
                shown in the payment app are yours; you do not need to complete the payment.
              </AlertDescription>
            </Alert>
            <QrCode value={testUri} size={200} label="Test UPI QR code" />
            <code className="max-w-full break-all text-xs text-muted-foreground">{testUri}</code>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
