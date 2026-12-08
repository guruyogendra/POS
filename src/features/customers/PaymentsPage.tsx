import { useQuery } from '@tanstack/react-query'
import { Info, Plus } from 'lucide-react'
import { useState } from 'react'

import { PageHeader } from '@/components/common/PageHeader'
import { QueryState } from '@/components/common/QueryState'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useApi } from '@/data/api-context'
import type { PaymentStatus } from '@/data/models'
import { useAuth } from '@/features/auth/use-auth'
import { formatCurrency } from '@/lib/format'

import { PAYMENT_STATUS_LABELS } from './labels'
import { PaymentsTable } from './PaymentsTable'
import { keys } from './queries'
import { RecordReceiptDialog } from './RecordReceiptDialog'
import { NativeSelect } from './shared'

export function PaymentsPage() {
  const api = useApi()
  const { can } = useAuth()
  const [recording, setRecording] = useState(false)
  const [tab, setTab] = useState('pending')
  const [status, setStatus] = useState<'all' | PaymentStatus>('all')

  const pending = useQuery({
    queryKey: keys.payments({ status: 'pending_verification' }),
    queryFn: () => api.payments.list({ status: 'pending_verification' }),
  })
  const all = useQuery({
    queryKey: keys.payments(status === 'all' ? {} : { status }),
    queryFn: () => api.payments.list(status === 'all' ? {} : { status }),
    enabled: tab === 'all',
  })
  const pendingTotal = (pending.data ?? []).reduce((s, p) => s + p.amount, 0)

  return (
    <>
      <PageHeader
        title="Payments"
        description="Customer receipts. Cash is confirmed by the cashier; UPI, bank transfer, cheque and card receipts count only after verification."
        actions={
          can('payments.record') && (
            <Button onClick={() => setRecording(true)}>
              <Plus aria-hidden /> Record receipt
            </Button>
          )
        }
      />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="pending">Pending verification{pending.data ? ` (${pending.data.length})` : ''}</TabsTrigger>
          <TabsTrigger value="all">All payments</TabsTrigger>
        </TabsList>
        <TabsContent value="pending">
          <Card>
            <CardContent className="grid gap-4">
              <Alert>
                <Info />
                <AlertDescription>
                  {can('payments.verify')
                    ? 'Match each receipt with the bank statement, cleared cheque or card settlement before verifying. Pending receipts are not credited to customers.'
                    : 'These receipts are waiting for an accountant or owner to verify them against the bank. They are not credited to customers yet.'}
                  {pending.data && pending.data.length > 0 && <> Total pending: <strong>{formatCurrency(pendingTotal)}</strong>.</>}
                </AlertDescription>
              </Alert>
              <QueryState isLoading={pending.isLoading} error={pending.error} onRetry={() => void pending.refetch()}>
                <PaymentsTable payments={pending.data ?? []} emptyTitle="Nothing waiting for verification" />
              </QueryState>
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="all">
          <Card>
            <CardContent className="grid gap-4">
              <NativeSelect aria-label="Filter by status" className="w-56" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
                <option value="all">All statuses</option>
                {(Object.keys(PAYMENT_STATUS_LABELS) as PaymentStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {PAYMENT_STATUS_LABELS[s]}
                  </option>
                ))}
              </NativeSelect>
              <QueryState isLoading={all.isLoading} error={all.error} onRetry={() => void all.refetch()}>
                <PaymentsTable payments={all.data ?? []} emptyTitle="No payments found" />
              </QueryState>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
      <RecordReceiptDialog open={recording} onOpenChange={setRecording} />
    </>
  )
}
