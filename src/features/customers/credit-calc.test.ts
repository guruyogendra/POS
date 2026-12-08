import { describe, expect, it } from 'vitest'

import type { InvoiceSummary, LedgerEntryRecord } from '@/data/models'

import {
  buildReceivableRows,
  effectiveCustomerTerms,
  parseRupeesInput,
  previewPaymentAllocation,
  summarizeReceivables,
  toLedgerRows,
} from './credit-calc'

const SETTINGS = { defaultCreditDays: 90, overdueInterestRatePercent: 18, interestGraceDays: 0 }

function inv(p: Partial<InvoiceSummary> & { id: string }): InvoiceSummary {
  return {
    invoiceNumber: p.id.toUpperCase(),
    invoiceDate: '2026-01-01',
    customerId: 'c1',
    customerName: 'Test',
    channel: 'wholesale',
    status: 'issued',
    isCreditSale: true,
    dueDate: '2026-04-01',
    grandTotal: 1000,
    amountPaid: 0,
    outstanding: 1000,
    ...p,
  }
}

describe('effectiveCustomerTerms', () => {
  it('labels defaults and overrides', () => {
    const d = effectiveCustomerTerms(SETTINGS, { creditDays: null, interestRatePercent: null })
    expect(d.creditDaysLabel).toBe('90 days (default)')
    expect(d.interestLabel).toBe('18% p.a. (default)')
    expect(d.policy.annualInterestBp).toBe(1800)
    const o = effectiveCustomerTerms(SETTINGS, { creditDays: 30, interestRatePercent: 12.5 })
    expect(o.creditDaysLabel).toBe('30 days (customer override)')
    expect(o.interestLabel).toBe('12.50% p.a. (customer override)')
    expect(o.policy.annualInterestBp).toBe(1250)
  })
})

describe('toLedgerRows', () => {
  it('computes a running balance in paise', () => {
    const recs: LedgerEntryRecord[] = [
      { id: 2, date: '2026-01-05', type: 'payment', description: 'p', debit: 0, credit: 250.5, invoiceId: null, paymentId: 'p1' },
      { id: 1, date: '2026-01-01', type: 'invoice', description: 'i', debit: 1000.1, credit: 0, invoiceId: 'i1', paymentId: null },
    ]
    const rows = toLedgerRows(recs)
    expect(rows.map((r) => r.balancePaise)).toEqual([100010, 74960])
  })
})

describe('buildReceivableRows', () => {
  it('ages invoices and estimates simple interest with partial payments', () => {
    const rows = buildReceivableRows({
      invoices: [
        inv({ id: 'a', grandTotal: 36500, outstanding: 26500, amountPaid: 10000 }),
        inv({ id: 'b', dueDate: '2026-12-31' }),
        inv({ id: 'x', status: 'cancelled', outstanding: 0 }),
      ],
      // ₹10,000 paid 10 days after due date
      allocations: [{ invoiceId: 'a', paymentId: 'p', amount: 10000, paymentDate: '2026-04-11' }],
      invoiceRates: { a: 10 },
      settings: SETTINGS,
      asOf: '2026-05-01',
    })
    expect(rows).toHaveLength(2)
    const a = rows.find((r) => r.invoice.id === 'a')!
    expect(a.daysOverdue).toBe(30)
    expect(a.bucket).toBe('1_30')
    // 36500 × 10% × 10/365 = 100 ; 26500 × 10% × 20/365 = 145.205… → 245.21
    expect(a.interestPaise).toBe(24521)
    const b = rows.find((r) => r.invoice.id === 'b')!
    expect(b.bucket).toBe('not_due')
    expect(b.interestPaise).toBe(0)
    expect(b.ratePercent).toBe(18)

    const s = summarizeReceivables(rows)
    expect(s.outstandingPaise).toBe(2650000 + 100000)
    expect(s.overduePaise).toBe(2650000)
    expect(s.overdueCount).toBe(1)
    expect(s.buckets['1_30'].count).toBe(1)
    expect(s.buckets.not_due.outstandingPaise).toBe(100000)
    expect(s.interestPaise).toBe(24521)
  })

  it('respects grace days and never charges interest on cash sales', () => {
    const rows = buildReceivableRows({
      invoices: [inv({ id: 'a' }), inv({ id: 'c', isCreditSale: false, dueDate: null })],
      allocations: [],
      invoiceRates: {},
      settings: { ...SETTINGS, interestGraceDays: 10 },
      asOf: '2026-04-11',
    })
    expect(rows.find((r) => r.invoice.id === 'a')!.interestPaise).toBe(0)
    expect(rows.find((r) => r.invoice.id === 'c')!.interestPaise).toBe(0)
  })
})

describe('previewPaymentAllocation', () => {
  const invoices = [
    inv({ id: 'new', invoiceDate: '2026-03-01', dueDate: '2026-05-30', outstanding: 500 }),
    inv({ id: 'old', invoiceDate: '2026-01-01', dueDate: '2026-04-01', outstanding: 300 }),
    inv({ id: 'paid', outstanding: 0 }),
  ]
  it('allocates oldest due first and leaves the rest on account', () => {
    const p = previewPaymentAllocation(100000, invoices)
    expect(p.lines.map((l) => [l.invoiceId, l.amountPaise, l.outstandingAfterPaise])).toEqual([
      ['old', 30000, 0],
      ['new', 50000, 0],
    ])
    expect(p.unallocatedPaise).toBe(20000)
  })
  it('settles the chosen invoice first', () => {
    const p = previewPaymentAllocation(60000, invoices, 'new')
    expect(p.lines.map((l) => [l.invoiceId, l.amountPaise])).toEqual([
      ['new', 50000],
      ['old', 10000],
    ])
    expect(p.unallocatedPaise).toBe(0)
  })
})

describe('parseRupeesInput', () => {
  it('accepts up to 2 dp', () => {
    expect(parseRupeesInput('1000')).toBe(100000)
    expect(parseRupeesInput('1,000.5')).toBe(100050)
    expect(parseRupeesInput('0.015')).toBeNull()
    expect(parseRupeesInput('-1')).toBeNull()
    expect(parseRupeesInput('abc')).toBeNull()
  })
})

describe('customer form schema', () => {
  it('validates optional formats and keeps credit terms when the user cannot manage credit', async () => {
    const { customerSchema, customerToForm, formToCustomerInput } = await import('./customer-schema')
    const base = { ...customerToForm(null), name: 'A' }
    expect(customerSchema.safeParse(base).success).toBe(true)
    expect(customerSchema.safeParse({ ...base, pincode: '012345' }).success).toBe(false)
    expect(customerSchema.safeParse({ ...base, phone: 'abc' }).success).toBe(false)
    expect(customerSchema.safeParse({ ...base, gstin: '29ABCDE1234F1Z0' }).success).toBe(false)
    expect(customerSchema.safeParse({ ...base, creditLimit: '10.123' }).success).toBe(false)

    const typed = { ...base, creditAllowed: true, creditLimit: '5000', creditDays: '30', interestRatePercent: '12' }
    expect(formToCustomerInput(typed, null, false)).toMatchObject({ creditAllowed: false, creditLimit: null, creditDays: null, interestRatePercent: null })
    expect(formToCustomerInput(typed, null, true)).toMatchObject({ creditAllowed: true, creditLimit: 5000, creditDays: 30, interestRatePercent: 12 })
  })
})
