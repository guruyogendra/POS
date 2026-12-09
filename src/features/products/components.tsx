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

/** Small muted "incl. GST" / "+ GST" note next to a price (nothing while the setting is unknown). */
export function TaxBasisNote({ basis, className = '' }: { basis: string | null; className?: string }) {
  if (!basis) return null
  return <span className={`text-xs font-normal text-muted-foreground ${className}`}>{basis}</span>
}

/** Product GST status: rate + HSN, or warnings when missing. */
export function GstStatus({ ratePercent, hsnCode, compact = false }: { ratePercent: number | null; hsnCode: string | null; compact?: boolean }) {
  return (
    <div className={`flex flex-wrap items-center gap-1 ${compact ? 'text-xs' : 'text-sm'}`}>
      {ratePercent === null ? (
        <Badge variant="destructive" title="This product cannot be billed until a GST rate is set">
          GST rate not set
        </Badge>
      ) : (
        <span className="tabular-nums">GST {Number.isInteger(ratePercent) ? ratePercent : ratePercent.toFixed(2)}%</span>
      )}
      {hsnCode ? (
        <span className="text-muted-foreground">HSN {hsnCode}</span>
      ) : (
        <Badge variant="outline" className="border-amber-500/60 text-amber-800 dark:text-amber-300" title="B2B (GSTIN) invoices need an HSN code">
          HSN not set
        </Badge>
      )}
    </div>
  )
}
