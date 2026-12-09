import type { Category } from '@/data/models'

import { categoryLabel } from '../catalog-utils'

/** Checkbox list of categories (native checkboxes: accessible and easy to automate). */
export function CategoryChecklist({
  idPrefix,
  legend,
  hint,
  categories,
  value,
  onChange,
}: {
  idPrefix: string
  legend: string
  hint?: string
  categories: Category[]
  value: string[]
  onChange: (ids: string[]) => void
}) {
  const selected = new Set(value)
  const visible = categories.filter((c) => c.isActive || selected.has(c.id))
  return (
    <fieldset className="grid gap-1.5">
      <legend className="mb-1 text-sm font-medium">{legend}</legend>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      <div className="grid max-h-60 gap-1 overflow-y-auto rounded-md border p-2 sm:grid-cols-2">
        {visible.length === 0 && <p className="text-xs text-muted-foreground">No categories yet.</p>}
        {visible.map((c) => {
          const id = `${idPrefix}-${c.id}`
          return (
            <label key={c.id} htmlFor={id} className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                id={id}
                type="checkbox"
                className="size-4 accent-primary"
                checked={selected.has(c.id)}
                onChange={(e) => onChange(e.target.checked ? [...value, c.id] : value.filter((x) => x !== c.id))}
              />
              {categoryLabel(c, categories)}
              {!c.isActive && <span className="text-xs text-muted-foreground">(inactive)</span>}
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}
