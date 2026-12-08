import { describe, expect, it } from 'vitest'

import { allocatePaymentOldestFirst, validateManualAllocation, type OpenItem } from './allocation'
import {
  agingBucket,
  canExtendCredit,
  computeDueDate,
  computeOverdueInterest,
  daysOverdue,
  resolveCreditPolicy,
  simpleInterest,
} from './credit'
import { addDays, daysBetween, parseIsoDate } from './dates'
import { financialYearLabel, financialYearRange, formatInvoiceNumber, shortFinancialYearLabel } from './financial-year'
import { buildLedger } from './ledger'

const DEFAULTS = { creditDays: 90, annualInterestBp: 1800, graceDays: 0 }

describe('credit terms', () => {
  it('defaults to 90 days and 18% p.a.', () => {
    expect(resolveCreditPolicy(DEFAULTS)).toEqual(DEFAULTS)
  })

  it('applies per-customer overrides', () => {
    expect(resolveCreditPolicy(DEFAULTS, { creditDays: 30, annualInterestBp: null })).toEqual({ ...DEFAULTS, creditDays: 30 })
  })

  it('rejects invalid terms', () => {
    expect(() => resolveCreditPolicy({ ...DEFAULTS, creditDays: -1 })).toThrow()
    expect(() => resolveCreditPolicy({ ...DEFAULTS, creditDays: 1.5 })).toThrow()
  })

  it('computes the due date as invoice date + credit days', () => {
    expect(computeDueDate('2026-01-01', 90)).toBe('2026-04-01')
    expect(computeDueDate('2026-11-15', 90)).toBe('2027-02-13')
    expect(computeDueDate('2028-01-01', 90)).toBe('2028-03-31') // leap year
  })

  it('counts overdue days', () => {
    expect(daysOverdue('2026-04-01', '2026-03-31')).toBe(0)
    expect(daysOverdue('2026-04-01', '2026-04-01')).toBe(0)
    expect(daysOverdue('2026-04-01', '2026-05-01')).toBe(30)
  })
})

describe('date helpers', () => {
  it('does date arithmetic without timezone drift', () => {
    expect(addDays('2026-03-29', 1)).toBe('2026-03-30')
    expect(daysBetween('2026-01-31', '2026-03-02')).toBe(30)
    expect(() => parseIsoDate('2026-02-30')).toThrow()
  })
})

describe('simple interest, Actual/365', () => {
  it('₹1,00,000 at 18% for 30 days = ₹1,479.45', () => {
    expect(simpleInterest(10_000_000, 1800, 30)).toBe(147_945)
  })

  it('uses 365 days even in leap years', () => {
    expect(simpleInterest(3_650_000, 1800, 366)).toBe(658_800)
  })

  it('is zero for non-positive inputs', () => {
    expect(simpleInterest(0, 1800, 10)).toBe(0)
    expect(simpleInterest(100, 1800, 0)).toBe(0)
    expect(simpleInterest(100, 0, 10)).toBe(0)
  })
})

describe('overdue interest on an invoice', () => {
  const policy = { annualInterestBp: 1800, graceDays: 0 }

  it('charges nothing before or on the due date', () => {
    const r = computeOverdueInterest({ amountPaise: 1_000_000, dueDate: '2026-04-01', payments: [], asOf: '2026-04-01', policy })
    expect(r.interestPaise).toBe(0)
    expect(r.daysOverdue).toBe(0)
  })

  it('accrues on the full amount when unpaid', () => {
    const r = computeOverdueInterest({ amountPaise: 3_650_000, dueDate: '2028-02-01', payments: [], asOf: '2028-03-01', policy })
    expect(r.daysOverdue).toBe(29)
    expect(r.interestPaise).toBe(52_200) // 36,500 × 18% × 29/365
  })

  it('reduces principal from the date of a partial payment', () => {
    const r = computeOverdueInterest({
      amountPaise: 1_000_000,
      dueDate: '2026-01-31',
      payments: [{ date: '2026-03-02', amountPaise: 400_000 }],
      asOf: '2026-04-01',
      policy,
    })
    // 10,000 × 30 days + 6,000 × 30 days at 18% / 365 = ₹236.71
    expect(r.periods).toEqual([
      { from: '2026-01-31', to: '2026-03-02', days: 30, principalPaise: 1_000_000 },
      { from: '2026-03-02', to: '2026-04-01', days: 30, principalPaise: 600_000 },
    ])
    expect(r.interestPaise).toBe(23_671)
    expect(r.outstandingPaise).toBe(600_000)
  })

  it('stops accruing once fully paid', () => {
    const r = computeOverdueInterest({
      amountPaise: 3_650_000,
      dueDate: '2026-01-01',
      payments: [{ date: '2026-01-11', amountPaise: 3_650_000 }],
      asOf: '2026-12-31',
      policy,
    })
    expect(r.interestPaise).toBe(18_000) // 10 days
    expect(r.outstandingPaise).toBe(0)
  })

  it('ignores payments dated after the as-of date', () => {
    const r = computeOverdueInterest({
      amountPaise: 3_650_000,
      dueDate: '2026-01-01',
      payments: [{ date: '2026-02-01', amountPaise: 3_650_000 }],
      asOf: '2026-01-11',
      policy,
    })
    expect(r.interestPaise).toBe(18_000)
    expect(r.outstandingPaise).toBe(3_650_000)
  })

  it('applies payments made before the due date to principal', () => {
    const r = computeOverdueInterest({
      amountPaise: 3_650_000,
      dueDate: '2026-01-31',
      payments: [{ date: '2026-01-15', amountPaise: 1_825_000 }],
      asOf: '2026-02-10',
      policy,
    })
    expect(r.interestPaise).toBe(9000) // 18,250 × 18% × 10/365
  })

  it('honours grace days (interest from end of grace period)', () => {
    const r = computeOverdueInterest({
      amountPaise: 3_650_000,
      dueDate: '2026-01-31',
      payments: [],
      asOf: '2026-02-17',
      policy: { annualInterestBp: 1800, graceDays: 7 },
    })
    expect(r.interestStartDate).toBe('2026-02-07')
    expect(r.interestPaise).toBe(18_000)
  })
})

describe('aging and credit limits', () => {
  it('buckets by days overdue', () => {
    expect(agingBucket('2026-04-01', '2026-04-01')).toBe('not_due')
    expect(agingBucket('2026-04-01', '2026-04-15')).toBe('1_30')
    expect(agingBucket('2026-04-01', '2026-05-15')).toBe('31_60')
    expect(agingBucket('2026-04-01', '2026-06-30')).toBe('61_90')
    expect(agingBucket('2026-04-01', '2026-07-01')).toBe('over_90')
  })

  it('checks credit limits', () => {
    expect(canExtendCredit(50_000, 50_000, 100_000)).toBe(true)
    expect(canExtendCredit(50_001, 50_000, 100_000)).toBe(false)
    expect(canExtendCredit(10 ** 9, 1, null)).toBe(true)
  })
})

describe('payment allocation', () => {
  const items: OpenItem[] = [
    { id: 'inv-2', date: '2026-02-01', dueDate: '2026-05-02', outstandingPaise: 50_000 },
    { id: 'inv-1', date: '2026-01-01', dueDate: '2026-04-01', outstandingPaise: 30_000 },
    { id: 'inv-3', date: '2026-03-01', dueDate: '2026-05-30', outstandingPaise: 20_000 },
    { id: 'paid', date: '2025-12-01', dueDate: '2026-03-01', outstandingPaise: 0 },
  ]

  it('allocates oldest due first, with partial allocation of the last item', () => {
    expect(allocatePaymentOldestFirst(60_000, items)).toEqual({
      allocations: [
        { itemId: 'inv-1', amountPaise: 30_000 },
        { itemId: 'inv-2', amountPaise: 30_000 },
      ],
      unallocatedPaise: 0,
    })
  })

  it('leaves the excess as an advance', () => {
    const r = allocatePaymentOldestFirst(120_000, items)
    expect(r.allocations).toHaveLength(3)
    expect(r.unallocatedPaise).toBe(20_000)
  })

  it('rejects non-positive payments', () => {
    expect(() => allocatePaymentOldestFirst(0, items)).toThrow()
  })

  it('validates manual allocations', () => {
    expect(() => validateManualAllocation(10_000, items, [{ itemId: 'inv-3', amountPaise: 10_000 }])).not.toThrow()
    expect(() => validateManualAllocation(10_000, items, [{ itemId: 'inv-3', amountPaise: 20_000 }])).toThrow(/exceed/)
    expect(() => validateManualAllocation(50_000, items, [{ itemId: 'inv-3', amountPaise: 20_001 }])).toThrow(/outstanding/)
    expect(() => validateManualAllocation(50_000, items, [{ itemId: 'nope', amountPaise: 1 }])).toThrow(/Unknown/)
  })
})

describe('customer ledger', () => {
  it('orders entries and computes a running balance', () => {
    const rows = buildLedger([
      { id: 'p1', date: '2026-02-10', type: 'payment', description: 'Payment', debitPaise: 0, creditPaise: 40_000, sequence: 3 },
      { id: 'i1', date: '2026-01-05', type: 'invoice', description: 'Invoice 1', debitPaise: 100_000, creditPaise: 0, sequence: 1 },
      { id: 'n1', date: '2026-02-10', type: 'interest', description: 'Interest', debitPaise: 1_500, creditPaise: 0, sequence: 2 },
    ])
    expect(rows.map((r) => [r.id, r.balancePaise])).toEqual([
      ['i1', 100_000],
      ['n1', 101_500],
      ['p1', 61_500],
    ])
  })
})

describe('financial year and invoice numbering', () => {
  it('labels Indian financial years (April–March)', () => {
    expect(financialYearLabel('2026-03-31')).toBe('2025-26')
    expect(financialYearLabel('2026-04-01')).toBe('2026-27')
    expect(financialYearLabel('2026-12-09', 1)).toBe('2026')
    expect(financialYearRange('2026-27')).toEqual({ start: '2026-04-01', end: '2027-03-31' })
  })

  it('uses short FY labels so default invoice numbers fit 16 characters', () => {
    expect(shortFinancialYearLabel('2026-27')).toBe('26-27')
    expect(shortFinancialYearLabel('2026')).toBe('2026')
    const defaults = { prefix: 'INV', padding: 5, includeFinancialYear: true, separator: '/' }
    expect(formatInvoiceNumber(defaults, 1, shortFinancialYearLabel('2026-27'))).toBe('INV/26-27/00001')
    expect(formatInvoiceNumber(defaults, 999_999, shortFinancialYearLabel('2026-27'))).toBe('INV/26-27/999999')
    expect(() => formatInvoiceNumber(defaults, 1, '2026-27')).toThrow(/16/)
  })

  it('formats invoice numbers within GST limits', () => {
    const fmt = { prefix: 'GP', padding: 5, includeFinancialYear: true, separator: '/' }
    expect(formatInvoiceNumber(fmt, 42, '2026-27')).toBe('GP/2026-27/00042')
    expect(() => formatInvoiceNumber({ ...fmt, prefix: 'TOOLONG' }, 1, '2026-27')).toThrow(/16/)
    expect(() => formatInvoiceNumber({ ...fmt, separator: '_' }, 1, '2026-27')).toThrow(/letters/)
    expect(() => formatInvoiceNumber(fmt, 0, '2026-27')).toThrow()
  })
})
