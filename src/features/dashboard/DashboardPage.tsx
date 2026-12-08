import { CheckCircle2 } from 'lucide-react'

import { PageHeader } from '@/components/common/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { BUSINESS_RULE_DEFAULTS } from '@/config/business-rules'
import { NAV_ITEMS } from '@/config/navigation'
import { useAuth } from '@/features/auth/use-auth'

export function DashboardPage() {
  const { user } = useAuth()
  const modules = NAV_ITEMS.filter((item) => item.phase > 0).sort((a, b) => a.phase - b.phase)

  return (
    <>
      <PageHeader title="Dashboard" description="Project foundation is running." />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>System status</CardTitle>
            <CardDescription>Foundation checks</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            <p className="flex items-center gap-2">
              <CheckCircle2 className="size-4 text-green-600" aria-hidden />
              Supabase Auth session active ({user?.email})
            </p>
            <p className="flex items-center gap-2">
              <CheckCircle2 className="size-4 text-green-600" aria-hidden />
              Routing, data layer and UI system loaded
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Business rule defaults</CardTitle>
            <CardDescription>Will move to database settings in Phase 1</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            <p>Default credit period: {BUSINESS_RULE_DEFAULTS.creditPeriodDays} days</p>
            <p>Overdue interest: {BUSINESS_RULE_DEFAULTS.overdueInterestAnnualPercent}% per annum</p>
            <p className="text-muted-foreground">GST rates and prices are configured by the business, not hard-coded.</p>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Module roadmap</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-2">
            {modules.map((m) => (
              <div key={m.path} className="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
                <span className="flex items-center gap-2">
                  <m.icon className="size-4 text-muted-foreground" aria-hidden />
                  {m.label}
                </span>
                <Badge variant="outline">Phase {m.phase}</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </>
  )
}
