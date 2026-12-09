import { Store, Warehouse } from 'lucide-react'
import { Link, Navigate } from 'react-router'

import { PageHeader } from '@/components/common/PageHeader'
import { RequirePermission } from '@/features/auth/RequirePermission'
import { useAuth } from '@/features/auth/use-auth'
import { cn } from '@/lib/utils'

/** Two clearly separate entry points. Users who can only bill retail go straight to Retail POS. */
export function PosLandingPage() {
  const { can } = useAuth()
  if (can('sales.create') && !can('sales.wholesale')) return <Navigate to="/pos/retail" replace />
  const entries = [
    {
      to: '/pos/retail',
      title: 'Retail Billing',
      icon: Store,
      lines: ['Walk-in customers', 'Retail prices — GST included in the price', 'Stock from the retail shop'],
      tone: 'border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-50',
      enabled: can('sales.create'),
    },
    {
      to: '/pos/wholesale',
      title: 'Wholesale Billing',
      icon: Warehouse,
      lines: ['Business customers with GSTIN / bulk buyers', 'Wholesale prices — GST added on top', 'Stock from the warehouse · credit terms'],
      tone: 'border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-950 dark:bg-indigo-950/40 dark:text-indigo-50',
      enabled: can('sales.wholesale'),
    },
  ].filter((e) => e.enabled)
  return (
    <RequirePermission anyOf={['sales.create', 'sales.wholesale']}>
      <PageHeader title="Billing" description="Choose the type of bill. Retail and wholesale billing are separate screens with their own prices, GST treatment and stock." />
      <div className="grid gap-4 md:grid-cols-2">
        {entries.map(({ to, title, icon: Icon, lines, tone }) => (
          <Link key={to} to={to} className={cn('grid gap-3 rounded-2xl border-2 p-6 transition-colors', tone)} data-testid={`pos-entry-${to.split('/').pop()}`}>
            <Icon className="size-10" aria-hidden />
            <span className="text-2xl font-bold">{title}</span>
            <ul className="grid gap-1 text-sm opacity-90">
              {lines.map((l) => (
                <li key={l}>• {l}</li>
              ))}
            </ul>
          </Link>
        ))}
      </div>
    </RequirePermission>
  )
}
