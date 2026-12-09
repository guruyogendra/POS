/**
 * Pure aggregation for the dashboard. Money is summed in paise (integers) so
 * totals never drift; quantities go through the stock helpers (meters and
 * pieces are never added together).
 */
import type { InvoiceSummary, SaleChannel, StockTransfer } from '@/data/models'
import { paiseToRupees, rupeesToPaise } from '@/domain/money'

export interface SalesFigure {
  amount: number
  count: number
}

const sumRupees = (values: number[]): number => paiseToRupees(values.reduce((s, v) => s + rupeesToPaise(v), 0))

const figure = (rows: Pick<InvoiceSummary, 'grandTotal'>[]): SalesFigure => ({ amount: sumRupees(rows.map((r) => r.grandTotal)), count: rows.length })

/** Issued (not cancelled) invoices dated `today`, split by sales channel. */
export function salesOn(invoices: readonly InvoiceSummary[], today: string): Record<SaleChannel | 'total', SalesFigure> {
  const todays = invoices.filter((i) => i.invoiceDate === today && i.status === 'issued')
  return {
    retail: figure(todays.filter((i) => i.channel === 'retail')),
    wholesale: figure(todays.filter((i) => i.channel === 'wholesale')),
    total: figure(todays),
  }
}

export interface CreditFigures {
  outstanding: number
  openCount: number
  overdue: number
  overdueCount: number
  /** Overdue invoices, most overdue first. */
  overdueInvoices: InvoiceSummary[]
}

/** Open credit (issued credit sales with an outstanding balance) and the part past its due date. */
export function creditFigures(invoices: readonly InvoiceSummary[], today: string): CreditFigures {
  const open = invoices.filter((i) => i.isCreditSale && i.status === 'issued' && i.outstanding > 0)
  const overdue = open.filter((i) => i.dueDate !== null && i.dueDate < today).sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''))
  return {
    outstanding: sumRupees(open.map((i) => i.outstanding)),
    openCount: open.length,
    overdue: sumRupees(overdue.map((i) => i.outstanding)),
    overdueCount: overdue.length,
    overdueInvoices: overdue,
  }
}

export interface TransferQueue {
  requested: number
  approved: number
  dispatched: number
  /** Open transfers, oldest first. */
  open: StockTransfer[]
}

export function transferQueue(transfers: readonly StockTransfer[]): TransferQueue {
  const open = transfers
    .filter((t) => t.status === 'requested' || t.status === 'approved' || t.status === 'dispatched')
    .sort((a, b) => a.transferDate.localeCompare(b.transferDate) || a.transferNumber.localeCompare(b.transferNumber))
  return {
    requested: open.filter((t) => t.status === 'requested').length,
    approved: open.filter((t) => t.status === 'approved').length,
    dispatched: open.filter((t) => t.status === 'dispatched').length,
    open,
  }
}

/** Whole days between two ISO dates (b − a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)
}
