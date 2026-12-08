import { useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { useState } from 'react'

import { NativeSelect } from '@/components/common/NativeSelect'
import { Input } from '@/components/ui/input'
import { useApi } from '@/data/api-context'
import { errorMessage } from '@/data/errors'
import type { CatalogItem, UomKind } from '@/data/models'
import { useDebouncedValue } from '@/hooks/use-debounced-value'

import { inventoryKeys } from './queries'

function describe(i: CatalogItem): string {
  const attrs = [i.fabricCount, i.colour, i.width, i.design, i.quality].filter(Boolean).join(', ')
  return `${i.productName} — ${i.sku}${attrs ? ` (${attrs})` : ''}`
}

/** Search + select for an active product variant of the given unit kind. */
export function VariantPicker({
  id,
  uom,
  value,
  onChange,
  invalid,
}: {
  id: string
  uom: UomKind
  value: string
  onChange: (item: CatalogItem | null) => void
  invalid?: boolean
}) {
  const api = useApi()
  const [search, setSearch] = useState('')
  const term = useDebouncedValue(search.trim(), 250)
  const items = useQuery({
    queryKey: inventoryKeys.variantPicker(uom, term),
    queryFn: () => api.catalog.listItems({ uom, search: term, limit: 100 }),
  })
  const list = items.data ?? []
  const [selected, setSelected] = useState<CatalogItem | null>(null)
  // Keep the chosen item visible even when the current search no longer matches it.
  const options = selected && selected.variantId === value && !list.some((i) => i.variantId === value) ? [selected, ...list] : list

  return (
    <div className="grid gap-2">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          id={`${id}-search`}
          className="pl-8"
          placeholder={`Search ${uom === 'meter' ? 'fabric' : 'piece'} products by name, SKU, colour…`}
          aria-label="Search products"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      <NativeSelect
        id={id}
        value={value}
        aria-invalid={invalid || undefined}
        onChange={(e) => {
          const item = options.find((i) => i.variantId === e.target.value) ?? null
          setSelected(item)
          onChange(item)
        }}
      >
        <option value="">
          {items.isLoading ? 'Loading…' : options.length ? `Select a product (${options.length} found)` : 'No matching products'}
        </option>
        {options.map((i) => (
          <option key={i.variantId} value={i.variantId}>
            {describe(i)}
          </option>
        ))}
      </NativeSelect>
      {items.error && <p className="text-xs text-destructive">{errorMessage(items.error)}</p>}
    </div>
  )
}
