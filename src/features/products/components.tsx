import { Badge } from '@/components/ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

import { fromSelectValue, NONE, toSelectValue } from './catalog-utils'

export function StatusBadge({ active }: { active: boolean }) {
  return active ? <Badge variant="secondary">Active</Badge> : <Badge variant="outline">Inactive</Badge>
}

export interface SelectOption {
  value: string
  label: string
}

/**
 * Select bound to a string value where '' means "none". With `allowNone`, a "—" option clears the
 * value; without it the placeholder is shown until something is chosen.
 */
export function OptionSelect({
  id,
  value,
  onChange,
  options,
  placeholder = 'Select…',
  allowNone = false,
  noneLabel = '—',
  disabled,
  invalid,
  ariaLabel,
}: {
  id?: string
  value: string
  onChange: (value: string) => void
  options: SelectOption[]
  placeholder?: string
  allowNone?: boolean
  noneLabel?: string
  disabled?: boolean
  invalid?: boolean
  ariaLabel?: string
}) {
  return (
    <Select
      value={allowNone ? toSelectValue(value) : value}
      onValueChange={(v) => onChange(fromSelectValue(v))}
      disabled={disabled}
    >
      <SelectTrigger id={id} className="w-full" aria-invalid={invalid || undefined} aria-label={ariaLabel}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {allowNone && <SelectItem value={NONE}>{noneLabel}</SelectItem>}
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
