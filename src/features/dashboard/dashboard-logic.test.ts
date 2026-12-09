import { describe, expect, it } from 'vitest'

import type { InvoiceSummary, StockTransfer } from '@/data/models'

import { creditFigures, daysBetween, salesOn, transferQueue } from './dashboard-logic'

const inv = (over: Partial<InvoiceSummary>): InvoiceSummary => ({
  id: Math.random().toString(36),
  invoiceNumber: 'INV',
  invoiceDate: '2026-12-09',
  customerId: null,
  customerName: '',
  channel: 'retail',
  status: 'issued',
  isCreditSale: false,
  dueDate: null,
  grandTotal: 0,
  amountPaid: 0,
  outstanding: 0,
  ...over,
})

describe('salesOn', () => {
  it('splits today’s issued invoices by channel and sums exactly', () => {
    const rows = [
      inv({ grandTotal: 0.1 }),
      inv({ grandTotal: 0.2 }),
      inv({ channel: 'wholesale', grandTotal: 1000.5 }),
      inv({ channel: 'wholesale', grandTotal: 99, status: 'cancelled' }),
      inv({ grandTotal: 50, invoiceDate: '2026-12-08' }),
    ]
    expect(salesOn(rows, '2026-12-09')).toEqual({
      retail: { amount: 0.3, count: 2 },
      wholesale: { amount: 1000.5, count: 1 },
      total: { amount: 1000.8, count: 3 },
    })
  })
  it('is zero with no invoices', () => {
    expect(salesOn([], '2026-12-09').total).toEqual({ amount: 0, count: 0 })
  })
})

describe('creditFigures', () => {
  it('counts open credit and the overdue part, most overdue first', () => {
    const rows = [
      inv({ isCreditSale: true, outstanding: 100, dueDate: '2026-12-01', invoiceNumber: 'A' }),
      inv({ isCreditSale: true, outstanding: 200, dueDate: '2026-11-01', invoiceNumber: 'B' }),
      inv({ isCreditSale: true, outstanding: 300, dueDate: '2026-12-09' }), // due today: not overdue
      inv({ isCreditSale: true, outstanding: 400, dueDate: null }),
      inv({ isCreditSale: true, outstanding: 0, dueDate: '2026-01-01' }), // settled
      inv({ isCreditSale: true, outstanding: 500, dueDate: '2026-01-01', status: 'cancelled' }),
      inv({ isCreditSale: false, outstanding: 50 }),
    ]
    const c = creditFigures(rows, '2026-12-09')
    expect(c.outstanding).toBe(1000)
    expect(c.openCount).toBe(4)
    expect(c.overdue).toBe(300)
    expect(c.overdueCount).toBe(2)
    expect(c.overdueInvoices.map((i) => i.invoiceNumber)).toEqual(['B', 'A'])
  })
})

describe('transferQueue', () => {
  const t = (status: StockTransfer['status'], transferDate: string, transferNumber: string) => ({ status, transferDate, transferNumber }) as StockTransfer
  it('counts open transfers by stage, oldest first', () => {
    const q = transferQueue([t('received', '2026-12-01', 'T1'), t('approved', '2026-12-05', 'T3'), t('requested', '2026-12-02', 'T2'), t('dispatched', '2026-12-08', 'T4')])
    expect([q.requested, q.approved, q.dispatched]).toEqual([1, 1, 1])
    expect(q.open.map((x) => x.transferNumber)).toEqual(['T2', 'T3', 'T4'])
  })
})

describe('daysBetween', () => {
  it('counts calendar days', () => {
    expect(daysBetween('2026-11-30', '2026-12-09')).toBe(9)
    expect(daysBetween('2026-12-09', '2026-12-09')).toBe(0)
  })
})
