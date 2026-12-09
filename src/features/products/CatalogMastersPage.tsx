import { ArrowLeft } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'

import { PageHeader } from '@/components/common/PageHeader'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

import { AttributesTab } from './masters/AttributesTab'
import { BrandsTab } from './masters/BrandsTab'
import { BulkRulesTab } from './masters/BulkRulesTab'
import { CategoriesTab } from './masters/CategoriesTab'
import { FabricCountsTab } from './masters/FabricCountsTab'
import { HsnCodesTab } from './masters/HsnCodesTab'

const TABS = [
  { value: 'categories', label: 'Categories', Component: CategoriesTab },
  { value: 'brands', label: 'Brands', Component: BrandsTab },
  { value: 'fabric-counts', label: 'Fabric counts', Component: FabricCountsTab },
  { value: 'attributes', label: 'Attributes', Component: AttributesTab },
  { value: 'hsn', label: 'HSN codes', Component: HsnCodesTab },
  { value: 'bulk-discounts', label: 'Bulk discounts', Component: BulkRulesTab },
] as const

export function CatalogMastersPage() {
  const [params, setParams] = useSearchParams()
  const requested = params.get('tab')
  const tab = TABS.some((t) => t.value === requested) ? (requested as string) : 'categories'

  return (
    <>
      <PageHeader
        title="Catalogue masters"
        description="Categories, brands, fabric counts, attributes (sizes, colours, …), HSN codes and bulk discounts used by products."
        actions={
          <Button asChild variant="outline">
            <Link to="/products">
              <ArrowLeft aria-hidden /> Products
            </Link>
          </Button>
        }
      />
      <Tabs value={tab} onValueChange={(v) => setParams({ tab: v }, { replace: true })} className="gap-4">
        <div className="max-w-full overflow-x-auto overflow-y-hidden">
          <TabsList>
            {TABS.map((t) => (
              <TabsTrigger key={t.value} value={t.value}>
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        {TABS.map(({ value, Component }) => (
          <TabsContent key={value} value={value}>
            <Component />
          </TabsContent>
        ))}
      </Tabs>
    </>
  )
}
