import { Construction } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import type { NavItem } from '@/config/navigation'

import { PageHeader } from './PageHeader'

/** Shown for modules that are planned but not yet implemented. */
export function ModulePlaceholder({ item }: { item: NavItem }) {
  return (
    <>
      <PageHeader
        title={item.label}
        description={item.description}
        actions={<Badge variant="secondary">Planned · Phase {item.phase}</Badge>}
      />
      <Card>
        <CardContent className="flex flex-col items-center gap-3 py-12 text-center text-muted-foreground">
          <Construction className="size-8" aria-hidden />
          <p>This module has not been built yet.</p>
          <p className="text-sm">See docs/ROADMAP.md for the delivery plan.</p>
        </CardContent>
      </Card>
    </>
  )
}
