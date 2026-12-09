import { useSearchParams } from 'react-router'

import { PageHeader } from '@/components/common/PageHeader'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAuth } from '@/features/auth/use-auth'

import { MovementReport } from './MovementReport'
import { GroupedStockReport, LowStockReport, StockSummaryReport } from './StockReports'
import { TransfersReport } from './TransfersReport'
import { ValuationReport } from './ValuationReport'

const ALL_TABS = [
  { value: 'summary', label: 'Stock summary' },
  { value: 'product', label: 'By product' },
  { value: 'brand', label: 'By brand' },
  { value: 'category', label: 'By category' },
  { value: 'size', label: 'By size' },
  { value: 'low-stock', label: 'Low stock' },
  { value: 'transfers', label: 'Monthly transfers' },
  { value: 'adjustments', label: 'Adjustments' },
  { value: 'damage', label: 'Damaged stock' },
  { value: 'valuation', label: 'Valuation' },
] as const
type Tab = (typeof ALL_TABS)[number]['value']

export function ReportsPage() {
  const { can } = useAuth()
  const [params, setParams] = useSearchParams()
  const tabs = ALL_TABS.filter((t) => t.value !== 'valuation' || can('costs.view'))
  const requested = params.get('tab')
  const tab: Tab = tabs.find((t) => t.value === requested)?.value ?? 'summary'

  return (
    <>
      <PageHeader
        title="Reports"
        description={
          can('inventory.all_locations')
            ? 'Inventory reports across all warehouse and retail locations.'
            : 'Inventory reports for the locations you have access to.'
        }
      />
      <Tabs value={tab} onValueChange={(v) => setParams(v === 'summary' ? {} : { tab: v }, { replace: true })}>
        <div className="overflow-x-auto overflow-y-hidden">
          <TabsList>
            {tabs.map((t) => (
              <TabsTrigger key={t.value} value={t.value}>
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        <TabsContent value="summary" className="mt-2">
          <StockSummaryReport />
        </TabsContent>
        <TabsContent value="product" className="mt-2">
          <GroupedStockReport dimension="product" />
        </TabsContent>
        <TabsContent value="brand" className="mt-2">
          <GroupedStockReport dimension="brand" />
        </TabsContent>
        <TabsContent value="category" className="mt-2">
          <GroupedStockReport dimension="category" />
        </TabsContent>
        <TabsContent value="size" className="mt-2">
          <GroupedStockReport dimension="size" />
        </TabsContent>
        <TabsContent value="low-stock" className="mt-2">
          <LowStockReport />
        </TabsContent>
        <TabsContent value="transfers" className="mt-2">
          <TransfersReport />
        </TabsContent>
        <TabsContent value="adjustments" className="mt-2">
          <MovementReport kind="adjustment" />
        </TabsContent>
        <TabsContent value="damage" className="mt-2">
          <MovementReport kind="damage" />
        </TabsContent>
        {can('costs.view') && (
          <TabsContent value="valuation" className="mt-2">
            <ValuationReport />
          </TabsContent>
        )}
      </Tabs>
    </>
  )
}
