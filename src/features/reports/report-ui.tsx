import { Download } from 'lucide-react'
import type { ReactNode } from 'react'

import { LocationTypeBadge } from '@/components/common/LocationTypeBadge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { TableCell, TableHead } from '@/components/ui/table'
import { formatStock } from '@/lib/format'

import { downloadCsv } from './csv'
import type { CsvCell, QtySplit } from './report-logic'

export function CsvButton({ name, headers, rows, disabled }: { name: string; headers: string[]; rows: () => CsvCell[][]; disabled?: boolean }) {
  return (
    <Button size="sm" variant="outline" disabled={disabled} onClick={() => downloadCsv(name, headers, rows())}>
      <Download aria-hidden /> Export CSV
    </Button>
  )
}

/** Section wrapper: title + optional description + CSV button. */
export function ReportSection({ title, description, actions, children }: { title: string; description?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle className="text-base">{title}</CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  )
}

/** Meters and pieces shown separately — never added together. */
export function QtySplitText({ value }: { value: QtySplit }) {
  if (value.meters === 0 && value.pieces === 0) return <span className="text-muted-foreground">—</span>
  return (
    <span className="flex flex-col tabular-nums">
      {value.meters !== 0 && <span>{formatStock(value.meters, 'meter')}</span>}
      {value.pieces !== 0 && <span>{formatStock(value.pieces, 'piece')}</span>}
    </span>
  )
}

export function MetersCell({ value }: { value: number }) {
  return <TableCell className="text-right tabular-nums">{value === 0 ? <span className="text-muted-foreground">—</span> : formatStock(value, 'meter')}</TableCell>
}
export function PiecesCell({ value }: { value: number }) {
  return <TableCell className="text-right tabular-nums">{value === 0 ? <span className="text-muted-foreground">—</span> : formatStock(value, 'piece')}</TableCell>
}
export function NumHead({ children }: { children: ReactNode }) {
  return <TableHead className="text-right">{children}</TableHead>
}

/** Stat tile with meters and pieces on separate lines. */
export function SplitStat({ title, value, hint }: { title: string; value: QtySplit; hint?: string }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardDescription>{title}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="grid gap-0.5 text-xl font-semibold tabular-nums">
          <span>{formatStock(value.meters, 'meter')}</span>
          <span>{formatStock(value.pieces, 'piece')}</span>
        </div>
        {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  )
}

export { LocationTypeBadge }
